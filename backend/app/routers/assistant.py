from __future__ import annotations

import sys

import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..ai.providers import LLMError, LLMNotConfigured, make_provider
from ..config import settings, today
from ..db import get_db
from ..models import QAMessage, User, first_name_of
from ..prolog.engine import PrologError
from ..security import current_user, require_beneficiary, require_owner
from ..services import audit, policy_service, qa_service, vault_service
from ..services.integrity import ensure_intact

router = APIRouter(prefix="/api", tags=["assistant"])


class AskIn(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    as_handle: str | None = None  # owner preview only
    history_after: int | None = None  # "New chat": earlier messages are not used as context


def _owner_and_handle(db: Session, user: User, as_handle: str | None) -> tuple[User, str]:
    if user.role == "beneficiary":
        return db.get(User, user.owner_id), user.handle
    if user.role == "owner":
        if not as_handle:
            raise HTTPException(422, "Choose a beneficiary to preview as.")
        if as_handle not in policy_service.handles(db, user):
            raise HTTPException(404, "We couldn't find that beneficiary.")
        return user, as_handle
    raise HTTPException(403, "You don't have permission to do this.")


@router.get("/assistant/info")
def info(user: User = Depends(current_user)):
    try:
        provider = make_provider().describe()
        configured = True
    except LLMError as exc:
        provider, configured = {"provider": settings.llm_provider, "model": settings.llm_model, "error": str(exc)}, False
    return {**provider, "configured": configured}


@router.post("/assistant/ask")
def ask(body: AskIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    owner, handle = _owner_and_handle(db, user, body.as_handle)
    if owner.allow_ai_answers is False:
        if user.id == owner.id:  # the owner previewing: tell them it is their own switch and where it is
            raise HTTPException(403, "AI answers are turned off for your diary. Turn on \"Let the AI assistant answer my "
                                     "beneficiaries' questions\" in Settings → Profile, then save.")
        raise HTTPException(403, f"{owner.display_name} chose not to let the AI assistant answer questions about their "
                                 "diary. Letters and entries they shared can still be read directly.")
    try:
        answer = qa_service.ask(db, owner, user, handle, body.question, today(), history_after=body.history_after)
    except PrologError as exc:
        audit.record(db, owner.id, user, "assistant.engine_error", {"error": str(exc)[:200]})
        raise HTTPException(503, "The access engine is unavailable, so nothing can be shared right now.")
    except LLMNotConfigured as exc:
        print(f"[assistant] {exc}", file=sys.stderr, flush=True)
        audit.record(db, owner.id, user, "assistant.not_configured", {"error": str(exc)[:200]})
        raise HTTPException(503, "MMK AI isn't connected yet: the server has no AI key (LLM_API_KEY), so it can't answer.")
    except LLMError as exc:
        print(f"[assistant] {type(exc).__name__}: {exc}", file=sys.stderr, flush=True)
        audit.record(db, owner.id, user, "assistant.model_error", {"error": str(exc)[:200]})
        raise HTTPException(503, "MMK AI couldn't answer right now (the AI service is busy or unreachable). Try again in a minute.")
    return answer.to_dict()


@router.get("/assistant/scope")
def scope(as_handle: str, user: User = Depends(require_owner), db: Session = Depends(get_db)):
    """Owner preview: how much the chosen beneficiary's assistant could draw on after the owner's passing."""
    owner, handle = _owner_and_handle(db, user, as_handle)
    try:
        ctx, _ = qa_service.build_context(db, owner, handle, today(), assume_death=True)
    except PrologError:
        raise HTTPException(503, "The access engine is unavailable right now. Try again in a few minutes.")
    readable = sum(1 for v in ctx.views.values() if v.get("access") in ("summary", "verbatim"))
    return {"entries": len(ctx.views), "readable_entries": readable,
            "letters": sum(1 for x in ctx.letters if x["status"] == "released"),
            "sealed_letters": sum(1 for x in ctx.letters if x["status"] != "released")}


@router.get("/assistant/history")
def history(as_handle: str | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    q = select(QAMessage).where(QAMessage.asker_id == user.id)
    if as_handle:
        q = q.where(QAMessage.as_handle == as_handle)
    rows = db.scalars(q.order_by(QAMessage.id.desc()).limit(30)).all()
    return [{"id": r.id, "question": r.question, "answer": r.answer, "citations": json.loads(r.citations_json),
             "as_handle": r.as_handle, "created_at": r.created_at} for r in reversed(rows)]


@router.get("/letters")
def letters(user: User = Depends(require_beneficiary), db: Session = Depends(get_db)):
    """Letters addressed to this beneficiary that Prolog says are released today."""
    owner = db.get(User, user.owner_id)
    try:
        decisions = policy_service.decisions_for(db, owner, user.handle, today())
    except PrologError:
        raise HTTPException(503, "The access engine is unavailable, so nothing can be shared right now.")
    vault = vault_service.load_vault(db, owner)
    ensure_intact(db, owner, vault, user)
    released = []
    for e in vault.entries:
        if e.kind == "letter" and decisions.get(int(e.id)) and decisions[int(e.id)].level == "verbatim":
            released.append(e.render("verbatim"))
    audit.record(db, owner.id, user, "letters.view", {"released": [r["entry_id"] for r in released]})
    return sorted(released, key=lambda r: r["date"])


def _my_letters(db: Session, user: User) -> list[dict]:
    """This beneficiary's letters as the rules decide them today: released (with text) or sealed
    (title and opening date and time only). Other people's letters never appear."""
    owner = db.get(User, user.owner_id)
    try:
        decisions = policy_service.decisions_for(db, owner, user.handle, today())
    except PrologError:
        raise HTTPException(503, "The access engine is unavailable, so nothing can be shared right now.")
    vault = vault_service.load_vault(db, owner)
    ensure_intact(db, owner, vault, user)
    return qa_service.letters_for(vault, policy_service.current_protocol(db, owner), decisions, user.handle, today(),
                                  bool(owner.death_triggered_at))


@router.get("/letters/upcoming")
def upcoming_letters(user: User = Depends(require_beneficiary), db: Session = Depends(get_db)):
    """Letters for this person that have not opened yet: title and when they open, never their text."""
    out = [{k: x.get(k) for k in ("entry_id", "title", "opens_on", "opens_time")}
           for x in _my_letters(db, user) if x["status"] == "sealed"]
    return sorted(out, key=lambda x: (x["opens_on"] or "9999", x["opens_time"] or ""))


@router.get("/letters/{entry_id}")
def one_letter(entry_id: int, user: User = Depends(require_beneficiary), db: Session = Depends(get_db)):
    """One of this person's letters. Not open yet: 423 with when it opens (Release Date Not Reached).
    Anything else (someone else's letter, a diary entry, no such id) is simply not found."""
    mine = next((x for x in _my_letters(db, user) if x["entry_id"] == entry_id), None)
    if mine is None:
        raise HTTPException(404, "This letter is not available.")
    if mine["status"] != "released":
        raise HTTPException(423, {"message": "This letter isn't available yet.", "opens_on": mine.get("opens_on"),
                                  "opens_time": mine.get("opens_time")})
    audit.record(db, user.owner_id, user, "letters.view", {"released": [entry_id]})
    return {"entry_id": entry_id, "date": mine["date"], "title": mine["title"], "text": mine["text"]}


@router.get("/beneficiary/overview")
def overview(user: User = Depends(require_beneficiary), db: Session = Depends(get_db)):
    owner = db.get(User, user.owner_id)
    try:
        decisions = policy_service.decisions_for(db, owner, user.handle, today())
    except PrologError:
        raise HTTPException(503, "The access engine is unavailable right now. Try again in a few minutes.")
    vault = vault_service.load_vault(db, owner)
    ensure_intact(db, owner, vault, user)
    kinds = {int(e.id): e.kind for e in vault.entries}
    visible = [d for d in decisions.values() if d.level != "none"]
    return {
        "owner": owner.display_name,
        "owner_first_name": first_name_of(owner),
        "death_triggered": bool(owner.death_triggered_at),
        "shared_entries": sum(1 for d in visible if kinds.get(d.entry_id) == "text"),
        "released_letters": sum(1 for d in visible if kinds.get(d.entry_id) == "letter"),
    }
