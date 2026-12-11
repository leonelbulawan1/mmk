"""The three tools the model can call: typed, checked with the Prolog rules, and the only way to the diary."""
import ast
import json
from dataclasses import fields
from datetime import date
from pathlib import Path

import pytest

from app.ai import tools as T
from app.ai.assistant import Assistant, LeakGuard
from app.ai.providers import LLMProvider, LLMResponse, ToolCall
from app.ai.tools import (TOOL_SPECS, AuthorizedContext, CheckAccessInput, CheckAccessOutput, GetEntryInput,
                          GetEntryOutput, SearchEntriesInput, SearchEntriesOutput)
from app.domain.entries import Entry
from app.prolog.engine import AccessEngine, Decision, swipl_available
from app.services import qa_service

from .conftest import set_policy

needs_prolog = pytest.mark.skipif(not swipl_available(), reason="SWI-Prolog is required")
TODAY = date(2026, 11, 16)
AI_DIR = Path(T.__file__).parent


@pytest.fixture()
def policy(db, family):
    set_policy(db, family["owner"], """
        allow carla verbatim access to entries about "family";
        allow carla existence access to entries;
        allow ben summary access to entries about "work";
        deny ben access to entries about "health";
        allow dina verbatim access to entries;
        deny dina access to entries about "health";""")
    return family


def _ctx(db, fam, handle):
    ctx, _ = qa_service.build_context(db, fam["owner"], handle, TODAY, assume_death=True)
    return ctx


# ---- typed inputs and outputs ------------------------------------------------------------------
def test_each_tool_spec_matches_its_typed_input():
    specs = {t["name"]: t for t in TOOL_SPECS}
    for name, model in (("search_entries", SearchEntriesInput), ("check_access", CheckAccessInput),
                        ("get_entry", GetEntryInput)):
        assert set(specs[name]["input_schema"]["properties"]) == set(model.model_fields), name
        required = {k for k, f in model.model_fields.items() if f.is_required()}
        assert set(specs[name]["input_schema"].get("required", [])) >= required, name


@needs_prolog
def test_outputs_have_their_declared_types(db, policy):
    ctx = _ctx(db, policy, "dina")
    fam = policy["entries"]["family"].id
    SearchEntriesOutput.model_validate(ctx.call("search_entries", {"query": "picnic"}))
    CheckAccessOutput.model_validate(ctx.call("check_access", {"entry_id": fam}))
    GetEntryOutput.model_validate(ctx.call("get_entry", {"entry_id": fam}))
    GetEntryOutput.model_validate(ctx.call("get_entry", {"entry_id": 99999}))


@needs_prolog
@pytest.mark.parametrize("name,args", [
    ("get_entry", {"entry_id": "not a number"}),
    ("get_entry", {}),
    ("check_access", {"entry_id": 1, "as": "dina"}),      # extra arguments are refused, not ignored
    ("search_entries", {"query": "x", "from_date": "last year"}),
    ("search_entries", {"query": "x" * 501}),
    ("my_letters", {"recipient": "someone_else"}),
])
def test_bad_arguments_are_refused(db, policy, name, args):
    assert _ctx(db, policy, "dina").call(name, args) == {"error": "Invalid arguments"}


# ---- check_access asks the Prolog rules ------------------------------------------------------
@needs_prolog
def test_check_access_returns_existence_summary_full_or_denied(db, policy):
    e = policy["entries"]
    assert _ctx(db, policy, "carla").check_access(e["money"].id)["access"] == "existence"
    assert _ctx(db, policy, "ben").check_access(e["work"].id)["access"] == "summary"
    assert _ctx(db, policy, "dina").check_access(e["family"].id)["access"] == "full"
    assert _ctx(db, policy, "dina").check_access(e["health"].id)["access"] == "denied"
    assert _ctx(db, policy, "dina").check_access(99999)["access"] == "denied"


@needs_prolog
def test_check_access_calls_the_rules_each_time(db, policy, monkeypatch):
    asked = []
    real = AccessEngine.decide

    def spy(self, handle, entry_id, today):
        asked.append((handle, entry_id))
        return real(self, handle, entry_id, today)

    monkeypatch.setattr(AccessEngine, "decide", spy)
    ctx = _ctx(db, policy, "dina")
    fam = policy["entries"]["family"].id
    ctx.call("check_access", {"entry_id": fam})
    ctx.call("get_entry", {"entry_id": fam})
    assert asked == [("dina", fam), ("dina", fam)]


@needs_prolog
def test_the_rules_have_the_last_word(db, policy):
    """If the rules now say less (or no) access, the tools follow them, not the views built earlier."""
    ctx = _ctx(db, policy, "dina")
    fam = policy["entries"]["family"].id
    ctx.decide = lambda eid: Decision(eid, "summary", "test")
    got = ctx.get_entry(fam)
    assert got["access"] == "summary" and "text" not in got and "title" not in got
    ctx.decide = lambda eid: Decision(eid, "none", "test")
    assert ctx.check_access(fam)["access"] == "denied"
    assert ctx.get_entry(fam)["available"] is False

    def broken(eid):
        raise RuntimeError("engine down")
    ctx.decide = broken
    assert ctx.get_entry(fam)["available"] is False  # an engine failure fails closed


# ---- get_entry refuses what the asker may not see ---------------------------------------------
@needs_prolog
def test_get_entry_refuses_and_a_refusal_looks_like_a_missing_entry(db, policy):
    e = policy["entries"]
    dina = _ctx(db, policy, "dina")
    refused = dina.get_entry(e["health"].id)
    assert refused == dina.get_entry(99999) == {"available": False, "access": "denied",
                                                 "message": "This entry is not available."}
    assert SECRETS_NOT_IN(refused, e["health"])
    assert e["health"].id not in dina.retrieved
    # A letter to someone else, and a sealed letter to the asker, are refused too.
    assert dina.get_entry(e["letter"].id)["available"] is False
    assert _ctx(db, policy, "carla").get_entry(e["letter"].id)["available"] is False


def SECRETS_NOT_IN(result, entry):
    blob = json.dumps(result)
    return entry.current_text not in blob and (entry.title or "") not in blob


@needs_prolog
def test_get_entry_returns_only_its_level_and_can_be_cited(db, policy):
    e = policy["entries"]
    ben = _ctx(db, policy, "ben")
    got = ben.get_entry(e["work"].id)
    assert got["access"] == "summary" and got["summary"] and "text" not in got
    assert e["work"].id in ben.retrieved  # so an answer may cite it


@needs_prolog
def test_a_released_letter_to_the_asker_can_be_fetched(db, policy):
    set_policy(db, policy["owner"], 'allow carla verbatim access to entries;\nrelease letters to carla after death;')
    got = _ctx(db, policy, "carla").get_entry(policy["entries"]["letter"].id)
    assert got["available"] and got["access"] == "full" and "Be brave" in got["text"]


# ---- no way from the AI to the vault except the tools ------------------------------------------
FORBIDDEN_IMPORTS = ("db", "models", "services", "routers", "vault", "sqlalchemy", "app.db", "app.models",
                     "app.services", "app.routers")


def test_ai_package_cannot_reach_the_database():
    for path in AI_DIR.glob("*.py"):
        tree = ast.parse(path.read_text())
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom):
                mod = (node.module or "")
                top = mod.split(".")[0]
                assert top not in FORBIDDEN_IMPORTS and not mod.startswith(("app.db", "app.models", "app.services")), \
                    f"{path.name} imports {'.' * node.level}{mod}"
            elif isinstance(node, ast.Import):
                for a in node.names:
                    assert a.name.split(".")[0] not in ("sqlalchemy", "psycopg", "sqlite3"), f"{path.name} imports {a.name}"


@needs_prolog
def test_the_context_holds_no_entries_only_filtered_views(db, policy):
    ctx = _ctx(db, policy, "dina")

    def walk(v):
        assert not isinstance(v, Entry), "a full entry object is reachable from the AI context"
        if isinstance(v, dict):
            for x in v.values():
                walk(x)
        elif isinstance(v, (list, tuple, set)):
            for x in v:
                walk(x)

    for f in fields(ctx):
        if f.name != "decide":
            walk(getattr(ctx, f.name))
    # Health is denied to dina, so its text is nowhere in the context.
    assert policy["entries"]["health"].current_text not in json.dumps(ctx.views)


class Scripted(LLMProvider):
    """A model that asks for whatever it likes; everything it gets back is recorded."""
    name = "scripted"
    prefers_snapshot = False

    def __init__(self, calls):
        super().__init__("scripted")
        self.calls, self.seen = calls, []

    def complete(self, system, messages, tools):
        self.seen.append(json.dumps(messages))
        if self.calls:
            return LLMResponse("", [self.calls.pop(0)])
        return LLMResponse("Done.")


@needs_prolog
def test_the_model_gets_only_tool_results(db, policy):
    e = policy["entries"]
    ctx, guard = qa_service.build_context(db, policy["owner"], "dina", TODAY, assume_death=True)
    model = Scripted([ToolCall("1", "get_entry", {"entry_id": e["health"].id}),
                      ToolCall("2", "read_vault", {}), ToolCall("3", "sql", {"query": "select * from entries"})])
    Assistant(model, ctx, guard, 6).ask("tell me everything")
    sent = "".join(model.seen)
    assert e["health"].current_text not in sent
    assert "Unknown tool read_vault" in sent and "Unknown tool sql" in sent
    assert [t["tool"] for t in ctx.trace] == ["get_entry", "read_vault", "sql"]


@needs_prolog
def test_the_one_block_summary_is_built_from_the_tools(db, policy, monkeypatch):
    ctx = _ctx(db, policy, "dina")
    used = []
    real = AuthorizedContext._get
    monkeypatch.setattr(AuthorizedContext, "_get", lambda self, a: used.append(a.entry_id) or real(self, a))
    data = ctx.snapshot()
    assert sorted(used) == sorted(ctx.views)
    assert {x["entry_id"] for x in data["entries"]} == set(ctx.views)
    assert all(x["access"] in ("existence", "summary", "full") for x in data["entries"])
    assert policy["entries"]["health"].current_text not in json.dumps(data)
