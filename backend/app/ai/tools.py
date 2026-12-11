"""Tools exposed to the language model.

Security design
---------------
``AuthorizedContext`` is built from (a) the Prolog decisions for one beneficiary
and (b) the owner's vault.  At construction it renders each entry *at its
authorised level* and immediately discards the full entry objects.  From then on
the AI layer can only ever see these pre-filtered views:

* ``none``       -> the entry is absent entirely (indistinguishable from not existing)
* ``existence``  -> id + date + kind only
* ``summary``    -> + write-time summary and topics
* ``verbatim``   -> + title and text

The access decision therefore happens *before* any content is retrieved for AI
processing, and unauthorised content is never in memory reachable by the model.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Callable, Iterable, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from ..domain.entries import Entry, level_rank
from ..errors import AccessDenied
from ..prolog.engine import Decision

# ---- typed inputs and outputs ------------------------------------------------------------
# What the model may see about access. Prolog's levels map onto it: verbatim -> full, none -> denied.
Access = Literal["existence", "summary", "full", "denied"]
_PUBLIC = {"none": "denied", "existence": "existence", "summary": "summary", "verbatim": "full"}
_INTERNAL = {v: k for k, v in _PUBLIC.items()}


def public_access(level: str) -> Access:
    return _PUBLIC.get(level, "denied")  # anything unknown fails closed


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid")  # an unexpected argument is an invalid call, not ignored


class SearchEntriesInput(_In):
    query: str = Field("", max_length=500)
    from_date: date | None = None
    to_date: date | None = None


class SearchHit(BaseModel):
    entry_id: int
    date: str
    access: Access


class SearchEntriesOutput(BaseModel):
    results: list[SearchHit]
    count: int


class CheckAccessInput(_In):
    entry_id: int


class CheckAccessOutput(BaseModel):
    entry_id: int
    access: Access


class GetEntryInput(_In):
    entry_id: int


class GetEntryOutput(BaseModel):
    available: bool
    entry_id: int | None = None
    date: str | None = None
    kind: str | None = None
    access: Access
    title: str | None = None
    text: str | None = None
    summary: str | None = None
    topics: list[str] | None = None
    message: str | None = None


REFUSED = GetEntryOutput(available=False, access="denied", message="This entry is not available.")
NOT_AVAILABLE = REFUSED.model_dump(exclude_none=True)

TOOL_SPECS: list[dict[str, Any]] = [
    {
        "name": "search_entries",
        "description": ("Search the diary entries this person is allowed to see. Returns entry ids, dates and the "
                        "access level only - no content. Use get_entry to read an entry."),
        "input_schema": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "Keywords, names, topics or a year/month like 2019 or 2019-05."},
                "from_date": {"type": "string", "description": "Optional earliest entry date, YYYY-MM-DD."},
                "to_date": {"type": "string", "description": "Optional latest entry date, YYYY-MM-DD."},
            },
            "required": ["query"],
        },
    },
    {
        "name": "check_access",
        "description": ("Ask the Prolog access rules what this person may see of an entry: existence (only that it "
                        "exists and its date), summary, full (the text may be quoted) or denied. A missing entry "
                        "is also denied."),
        "input_schema": {"type": "object", "properties": {"entry_id": {"type": "integer"}}, "required": ["entry_id"]},
    },
    {
        "name": "entries_about_me",
        "description": ("Use when the person asks whether the diary mentions them or how often the owner wrote about "
                        "them. Returns only how many of the entries they may see mention them, and their dates. "
                        "It never returns content."),
        "input_schema": {"type": "object", "properties": {}},
    },
    {
        "name": "my_letters",
        "description": ("Letters the owner addressed to this person. A released letter includes its full text, which "
                        "may be quoted. A letter that is not released yet includes only its title and, if known, the "
                        "date it opens: say it is not released yet and never guess its content."),
        "input_schema": {"type": "object", "properties": {}},
    },
    {
        "name": "get_entry",
        "description": ("Retrieve an entry so it can be cited, at the level check_access allows: existence returns "
                        "only the date; summary a short summary and topics; full the title and text. A denied entry "
                        "is refused with available=false."),
        "input_schema": {"type": "object", "properties": {"entry_id": {"type": "integer"}}, "required": ["entry_id"]},
    },
]

_WORD = re.compile(r"[a-z0-9]+")
_STOP = frozenset("the a an of to and or in on at for with about did does do was were is are what when who how why "
                  "my your her his their mom dad she he they it me i you tell any anything know there".split())


def _terms(text: str) -> set[str]:
    return {w for w in _WORD.findall(text.lower()) if w not in _STOP and len(w) > 1}


_SUFFIXES = ("ings", "ing", "edly", "ed", "es", "s", "ly")


def stem(word: str) -> str:
    """Very small English stemmer so cook / cooked / cooking / cooks match each other."""
    for suf in _SUFFIXES:
        if word.endswith(suf) and len(word) - len(suf) >= 3:
            return word[: -len(suf)]
    return word


def stems(words) -> set[str]:
    return {stem(w) for w in words}


@dataclass
class AuthorizedContext:
    handle: str
    views: dict[int, dict[str, Any]] = field(default_factory=dict)
    # Entries (among the authorised ones) that mention the asker: id/date/access only. None = name is ambiguous.
    about_me: list[dict[str, Any]] | None = field(default_factory=list)
    # Letters addressed to the asker: released ones carry their text; sealed ones only title + opening date.
    letters: list[dict[str, Any]] = field(default_factory=list)
    retrieved: dict[int, dict[str, Any]] = field(default_factory=dict)  # what get_entry actually returned
    owner_name: str = ""  # the owner's first name, so answers can say "Elena wrote..." instead of "the owner"
    trace: list[dict[str, Any]] = field(default_factory=list)
    # Asks the Prolog rules for one entry (set by qa_service). None only in unit tests that build views by hand;
    # then the level the views were built at is used.
    decide: Callable[[int], Decision] | None = field(default=None, repr=False)

    @classmethod
    def build(cls, handle: str, entries: Iterable[Entry], decisions: dict[int, Decision],
              asker_names: set[str] | None = frozenset(), letters: list[dict[str, Any]] | None = None) -> "AuthorizedContext":
        """``asker_names``: lower-case names that refer to the asker (None when the name is ambiguous).
        ``letters``: the asker's own letters, already decided by Prolog (see qa_service.letters_for)."""
        views: dict[int, dict[str, Any]] = {}
        about_me: list[dict[str, Any]] | None = [] if asker_names is not None else None
        for e in entries:
            if e.kind == "letter":
                continue  # letters only reach their recipient, through my_letters
            d = decisions.get(int(e.id))
            level = d.level if d else "none"  # fail closed
            if level_rank(level) >= 1:
                view = e.render(level)
                if view:
                    views[int(e.id)] = view
                    # Mentions are checked while the full entry is in hand; only id/date/access are kept.
                    if about_me is not None and asker_names and {n.lower() for n in e.extraction.names} & asker_names:
                        about_me.append({"entry_id": int(e.id), "date": view["date"], "access": level})
        if about_me is not None:
            about_me.sort(key=lambda x: x["date"])
        return cls(handle=handle, views=views, about_me=about_me, letters=list(letters or []))

    @property
    def has_any(self) -> bool:
        return bool(self.views) or bool(self.letters)

    # ---- tool implementations ------------------------------------------------------------
    # Each tool takes its typed input and returns its typed output; ``call`` is the only door for the model.
    def search_entries(self, query: str = "", from_date: str | date | None = None,
                       to_date: str | date | None = None) -> dict:
        try:
            args = SearchEntriesInput(query=query or "", from_date=from_date or None, to_date=to_date or None)
        except ValidationError:
            return {"error": "Dates must be YYYY-MM-DD."}
        return self._search(args).model_dump()

    def _search(self, args: SearchEntriesInput) -> SearchEntriesOutput:
        terms = _terms(args.query)
        date_terms = set(re.findall(r"\b(\d{4}(?:-\d{2}){0,2})\b", args.query))
        lo, hi = args.from_date, args.to_date
        scored = []
        for eid, v in self.views.items():
            d = date.fromisoformat(v["date"])
            if (lo and d < lo) or (hi and d > hi):
                continue
            score = sum(3 for t in date_terms if v["date"].startswith(t))
            # Only the content the person may see is searchable (existence views have none).
            searchable = " ".join(str(v.get(k, "")) for k in ("title", "text", "summary")) + " " + " ".join(v.get("topics", []))
            words = stems(_WORD.findall(searchable.lower()))
            score += sum(2 if t in v.get("topics", []) else 1 for t in terms if stem(t) in words)
            if score > 0 or (not terms and not date_terms):
                scored.append((score, v["date"], eid, v["access"]))
        scored.sort(key=lambda x: (-x[0], x[1]))
        hits = [SearchHit(entry_id=eid, date=dt, access=public_access(acc)) for _, dt, eid, acc in scored[:8]]
        return SearchEntriesOutput(results=hits, count=len(hits))

    def check_access(self, entry_id: int) -> dict:
        return self._check(CheckAccessInput(entry_id=_as_int(entry_id))).model_dump()

    def _check(self, args: CheckAccessInput) -> CheckAccessOutput:
        """Asks the Prolog rules now (not a stored answer). The result is capped by what was prepared for this
        person, so a letter to someone else, or anything the views do not hold, is denied."""
        eid = args.entry_id
        held = self._held(eid)
        if self.decide is not None:
            try:
                level = self.decide(eid).level
            except Exception:  # the engine failed: fail closed
                level = "none"
        else:
            level = held["access"] if held else "none"
        if held is None or level_rank(level) < 1:
            return CheckAccessOutput(entry_id=eid, access="denied")
        level = min(level, held["access"], key=level_rank)
        return CheckAccessOutput(entry_id=eid, access=public_access(level))

    def _held(self, eid: int) -> dict[str, Any] | None:
        """The pre-filtered view of an entry, or of one of the asker's released letters."""
        if eid in self.views:
            return self.views[eid]
        letter = next((lt for lt in self.letters if lt["entry_id"] == eid and lt["status"] == "released"), None)
        if letter:
            return {"entry_id": eid, "date": letter["date"], "kind": "letter", "access": "verbatim",
                    "title": letter["title"], "text": letter["text"]}
        return None

    def _view(self, entry_id) -> tuple[int, dict[str, Any]]:
        eid = _as_int(entry_id)
        v = self.views.get(eid)
        if v is None:
            raise AccessDenied(f"entry {entry_id} is not authorised for {self.handle}")
        return eid, v

    def get_entry(self, entry_id: int) -> dict:
        return self._get(GetEntryInput(entry_id=_as_int(entry_id))).model_dump(exclude_none=True)

    def _get(self, args: GetEntryInput) -> GetEntryOutput:
        """Checks access with the Prolog rules first and refuses a denied entry. A refusal looks exactly like
        an entry that does not exist, so nothing is confirmed."""
        access = self._check(CheckAccessInput(entry_id=args.entry_id)).access
        held = self._held(args.entry_id)
        if access == "denied" or held is None:
            return REFUSED
        view = _at_level(held, _INTERNAL[access])
        self.retrieved[args.entry_id] = view
        return GetEntryOutput(available=True, entry_id=args.entry_id, date=view["date"], kind=view.get("kind"),
                              access=access, title=view.get("title"), text=view.get("text"),
                              summary=view.get("summary"), topics=view.get("topics"))

    def entries_about_me(self) -> dict:
        if self.about_me is None:  # AmbiguousName: never guess who is meant
            return {"count": 0, "dates": [], "note": "The asker's name is ambiguous, so mentions cannot be counted."}
        return {"count": len(self.about_me), "dates": [m["date"] for m in self.about_me],
                "readable": sum(1 for m in self.about_me if m["access"] in ("summary", "verbatim"))}

    def my_letters(self) -> dict:
        out = []
        for letter in self.letters:
            if letter["status"] == "released":
                self.retrieved[letter["entry_id"]] = {**letter, "access": "verbatim"}
            out.append(dict(letter))
        return {"letters": out, "count": len(out)}

    def snapshot(self, max_chars: int = 60_000) -> dict | None:
        """Everything this person may see, in one block, or None when it is too large (then the model
        searches with the tools instead). It is assembled only by calling the tools themselves (get_entry for
        each entry, my_letters, entries_about_me), so the same Prolog checks and refusals apply; there is no
        other way from the model to the diary."""
        ids = sorted(self.views, key=lambda i: self.views[i]["date"])
        before = dict(self.retrieved)
        entries = [r for r in (self.get_entry(i) for i in ids) if r.get("available")]
        about = self.entries_about_me()
        data = {"owner_name": self.owner_name or None, "entries": entries, "letters": self.my_letters()["letters"],
                "entries_mentioning_me": None if self.about_me is None else
                {"count": about["count"], "dates": about["dates"]}}
        if len(json.dumps(data, ensure_ascii=False)) > max_chars:
            self.retrieved = before  # nothing was sent, so nothing may be cited from it
            return None
        # Only entries whose content was sent can back a citation.
        self.retrieved = {k: v for k, v in self.retrieved.items() if v.get("access") in ("summary", "verbatim")}
        self.trace.append({"tool": "snapshot", "args": {"get_entry": len(ids), "my_letters": len(self.letters)}})
        return data

    def call(self, name: str, args: dict) -> dict:
        """The only way the model reaches the diary: a named tool, typed input in, typed output back."""
        typed = {"search_entries": (SearchEntriesInput, lambda a: self._search(a).model_dump()),
                 "check_access": (CheckAccessInput, lambda a: self._check(a).model_dump()),
                 "get_entry": (GetEntryInput, lambda a: self._get(a).model_dump(exclude_none=True))}
        plain = {"entries_about_me": self.entries_about_me, "my_letters": self.my_letters}
        try:
            if name in typed:
                model, run = typed[name]
                result = run(model.model_validate(args or {}))
            elif name in plain:
                if args:
                    raise TypeError("takes no arguments")
                result = plain[name]()
            else:
                result = {"error": f"Unknown tool {name}"}
        except AccessDenied:
            # Safe action: identical to an entry that does not exist, so nothing is confirmed.
            result = dict(NOT_AVAILABLE)
        except (ValidationError, TypeError):
            result = {"error": "Invalid arguments"}
        self.trace.append({"tool": name, "args": args})
        return result


def _at_level(view: dict[str, Any], level: str) -> dict[str, Any]:
    """A view cut down to a lower level (used if the rules now allow less than the view was built at)."""
    keep = {"existence": ("entry_id", "date", "kind", "access"),
            "summary": ("entry_id", "date", "kind", "access", "summary", "topics")}.get(level)
    out = dict(view) if keep is None else {k: view[k] for k in keep if k in view}
    out["access"] = level
    return out


def _as_int(v) -> int:
    try:
        return int(v)
    except (TypeError, ValueError):
        return -1
