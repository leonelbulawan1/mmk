"""Real model providers: Gemini (OpenAI-compatible), retries, fallback and follow-up questions.
No network: httpx.post is replaced by a fake service."""
import json
import json as json_mod

import httpx
import pytest

from app.ai import providers
from app.ai.providers import GeminiProvider, LLMError, LLMProvider, OfflineProvider
from app.ai.tools import TOOL_SPECS
from app.prolog.engine import swipl_available

from .test_ai import TODAY, _ask, policy  # noqa: F401  (fixture)


class FakeService:
    """Answers like Gemini: first a signed tool call, then text that cites what the tool returned."""

    def __init__(self, statuses=()):
        self.requests: list[dict] = []
        self.statuses = list(statuses)

    def __call__(self, url, json=None, headers=None, timeout=None):  # noqa: A002 - httpx signature
        self.requests.append({"url": url, "body": json, "headers": headers})
        req = httpx.Request("POST", url)
        if self.statuses:
            return httpx.Response(self.statuses.pop(0), json={"error": "busy"}, request=req)
        tool_msgs = [m for m in json["messages"] if m["role"] == "tool"]
        if not tool_msgs:
            msg = {"role": "assistant", "content": None, "tool_calls": [{
                "id": "c1", "type": "function", "extra_content": {"google": {"thought_signature": "SIG-1"}},
                "function": {"name": "search_entries", "arguments": '{"query": "picnic"}'}}]}
        elif len(tool_msgs) == 1:
            found = json_mod.loads(tool_msgs[0]["content"])
            first = (found.get("results") or found.get("entries") or [{}])[0] if isinstance(found, dict) else found[0]
            msg = {"role": "assistant", "content": "", "tool_calls": [{
                "id": "c2", "type": "function",
                "function": {"name": "get_entry", "arguments": json_mod.dumps({"entry_id": first.get("entry_id")})}}]}
        else:
            msg = {"role": "assistant", "content": "She wrote about a family picnic [2018-03-10]."}
        return httpx.Response(200, json={"choices": [{"message": msg}]}, request=req)


@pytest.fixture()
def fake(monkeypatch):
    svc = FakeService()
    monkeypatch.setattr(httpx, "post", svc)
    monkeypatch.setattr(providers, "_RETRY_WAITS", (0, 0))
    return svc


def test_gemini_defaults_and_request_shape(fake):
    g = GeminiProvider("", "test-key")
    assert g.describe() == {"provider": "gemini", "model": "gemini-flash-latest"}
    first = g.complete("sys", [{"role": "user", "content": "picnic?"}], TOOL_SPECS)
    req = fake.requests[0]
    assert req["url"] == "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"
    assert req["headers"]["Authorization"] == "Bearer test-key"
    assert req["body"]["reasoning_effort"] == "low"
    no_input = next(t for t in req["body"]["tools"] if t["function"]["name"] == "my_letters")
    assert "parameters" not in no_input["function"]  # Gemini rejects an object with no properties
    assert first.tool_calls[0].extra == {"extra_content": {"google": {"thought_signature": "SIG-1"}}}


def test_gemini_signature_is_sent_back_with_its_tool_call(fake):
    g = GeminiProvider("", "k")
    call = g.complete("sys", [{"role": "user", "content": "q"}], TOOL_SPECS).tool_calls[0]
    history = [{"role": "user", "content": "q"},
               {"role": "assistant", "content": "", "tool_calls": [
                   {"id": call.id, "name": call.name, "args": call.args, "extra": call.extra}]},
               {"role": "tool", "tool_call_id": call.id, "name": call.name, "content": "{}"}]
    g.complete("sys", history, TOOL_SPECS)
    sent = fake.requests[1]["body"]["messages"][2]["tool_calls"][0]
    assert sent["extra_content"]["google"]["thought_signature"] == "SIG-1"


def test_busy_service_is_retried(monkeypatch):
    svc = FakeService(statuses=[429, 503])
    monkeypatch.setattr(httpx, "post", svc)
    monkeypatch.setattr(providers, "_RETRY_WAITS", (0, 0))
    resp = GeminiProvider("", "k").complete("sys", [{"role": "user", "content": "q"}], TOOL_SPECS)
    assert resp.tool_calls and len(svc.requests) == 3


def test_bad_key_is_not_retried(monkeypatch):
    svc = FakeService(statuses=[400, 400, 400])
    monkeypatch.setattr(httpx, "post", svc)
    with pytest.raises(LLMError, match="400"):
        GeminiProvider("", "bad").complete("sys", [{"role": "user", "content": "q"}], TOOL_SPECS)
    assert len(svc.requests) == 1


def test_missing_key_is_reported():
    with pytest.raises(LLMError, match="LLM_API_KEY"):
        GeminiProvider("", "")


needs_prolog = pytest.mark.skipif(not swipl_available(), reason="SWI-Prolog is required")


@needs_prolog
def test_assistant_answers_through_gemini_with_citations(db, policy, fake):  # noqa: F811
    ans = _ask(db, policy, "carla", "Tell me about the family picnic", GeminiProvider("", "k"))
    assert ans.answer == "She wrote about a family picnic [2018-03-10]."
    assert ans.citations[0]["date"] == "2018-03-10"
    assert ans.model["provider"] == "gemini"


class Down(LLMProvider):
    name = "down"

    def complete(self, system, messages, tools):
        raise LLMError("Gemini returned 503: overloaded")


@needs_prolog
def test_model_outage_falls_back_to_the_built_in_model(db, policy):  # noqa: F811
    ans = _ask(db, policy, "carla", "Tell me about the family picnic", Down("x"))
    assert "[2018-03-10]" in ans.answer
    assert ans.model["provider"] == "offline" and ans.model["fallback"] is True


class Recorder(LLMProvider):
    name = "rec"

    def __init__(self):
        super().__init__("rec")
        self.messages = []
        self.inner = OfflineProvider()

    def complete(self, system, messages, tools):
        self.messages.append(json.loads(json.dumps(messages)))
        return self.inner.complete(system, messages, tools)


@needs_prolog
def test_follow_up_questions_see_the_earlier_turns(db, policy):  # noqa: F811
    _ask(db, policy, "carla", "Tell me about the family picnic", Recorder())
    rec = Recorder()
    _ask(db, policy, "carla", "When was that?", rec)
    first_call = rec.messages[0]
    assert [m["role"] for m in first_call[:3]] == ["user", "assistant", "user"]
    assert first_call[0]["content"] == "Tell me about the family picnic"
    assert first_call[2]["content"] == "When was that?"
