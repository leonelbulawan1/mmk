"""Real model providers: Gemini (generateContent), retries, fallback and follow-up questions.
No network: httpx.post is replaced by a fake service."""
import json

import httpx
import pytest

from app.ai import providers
from app.ai.providers import GeminiProvider, LLMError, LLMProvider, OfflineProvider
from app.ai.tools import TOOL_SPECS
from app.prolog.engine import swipl_available

from .test_ai import TODAY, _ask, policy  # noqa: F401  (fixture)


class FakeService:
    """Answers like Gemini's generateContent: a signed search call, then get_entry, then cited text."""

    def __init__(self, statuses=()):
        self.requests: list[dict] = []
        self.statuses = list(statuses)

    def __call__(self, url, json=None, headers=None, timeout=None):  # noqa: A002 - httpx signature
        self.requests.append({"url": url, "body": json, "headers": headers})
        req = httpx.Request("POST", url)
        if self.statuses:
            return httpx.Response(self.statuses.pop(0), json={"error": "busy"}, request=req)
        results = [p["functionResponse"] for c in json["contents"] for p in c["parts"] if "functionResponse" in p]
        if not results:
            parts = [{"thought": True, "text": "Let me search."},
                     {"functionCall": {"name": "search_entries", "args": {"query": "picnic"}}, "thoughtSignature": "SIG-1"}]
        elif len(results) == 1:
            first = (results[0]["response"].get("results") or [{}])[0]
            parts = [{"functionCall": {"name": "get_entry", "args": {"entry_id": first.get("entry_id")}}}]
        else:
            parts = [{"text": "She wrote about a family picnic [2018-03-10]."}]
        return httpx.Response(200, json={"candidates": [{"content": {"role": "model", "parts": parts}}]}, request=req)


@pytest.fixture()
def fake(monkeypatch):
    svc = FakeService()
    monkeypatch.setattr(httpx, "post", svc)
    monkeypatch.setattr(providers, "_RETRY_WAITS", (0, 0))
    return svc


def test_gemini_defaults_and_request_shape(fake):
    g = GeminiProvider("", "AQ.test-key")
    assert g.describe() == {"provider": "gemini", "model": "gemini-flash-latest"}
    first = g.complete("sys", [{"role": "user", "content": "picnic?"}], TOOL_SPECS)
    req = fake.requests[0]
    assert req["url"] == "https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent"
    # The key goes in x-goog-api-key, never as a Bearer token ("AQ." keys are refused as Bearer tokens).
    assert req["headers"] == {"x-goog-api-key": "AQ.test-key"}
    assert req["body"]["systemInstruction"] == {"parts": [{"text": "sys"}]}
    decls = req["body"]["tools"][0]["functionDeclarations"]
    assert "parameters" not in next(d for d in decls if d["name"] == "my_letters")
    assert first.text == ""  # the thinking summary is not part of the answer
    assert first.tool_calls[0].extra == {"thoughtSignature": "SIG-1"}


def test_old_openai_style_base_url_still_works():
    g = GeminiProvider("", "k", "https://generativelanguage.googleapis.com/v1beta/openai/")
    assert g._url.endswith("/v1beta/models/gemini-flash-latest:generateContent")


def test_gemini_signature_and_results_are_sent_back(fake):
    g = GeminiProvider("", "k")
    call = g.complete("sys", [{"role": "user", "content": "q"}], TOOL_SPECS).tool_calls[0]
    history = [{"role": "user", "content": "q"},
               {"role": "assistant", "content": "", "tool_calls": [
                   {"id": call.id, "name": call.name, "args": call.args, "extra": call.extra}]},
               {"role": "tool", "tool_call_id": call.id, "name": call.name, "content": '{"results": [], "count": 0}'}]
    g.complete("sys", history, TOOL_SPECS)
    contents = fake.requests[1]["body"]["contents"]
    assert contents[1] == {"role": "model", "parts": [
        {"functionCall": {"name": "search_entries", "args": {"query": "picnic"}}, "thoughtSignature": "SIG-1"}]}
    assert contents[2] == {"role": "user", "parts": [
        {"functionResponse": {"name": "search_entries", "response": {"results": [], "count": 0}}}]}


def test_a_call_without_signature_gets_the_placeholder():
    g = GeminiProvider("", "k")
    out = g._contents([{"role": "assistant", "content": "", "tool_calls": [
        {"id": "a", "name": "my_letters", "args": {}}, {"id": "b", "name": "entries_about_me", "args": {}}]}])
    assert out[0]["parts"][0]["thoughtSignature"] == GeminiProvider.SKIP_SIGNATURE
    assert "thoughtSignature" not in out[0]["parts"][1]  # only the first call of a turn carries one


def test_busy_service_is_retried(monkeypatch):
    svc = FakeService(statuses=[429, 503])
    monkeypatch.setattr(httpx, "post", svc)
    monkeypatch.setattr(providers, "_RETRY_WAITS", (0, 0))
    resp = GeminiProvider("gemini-flash-latest", "k").complete("sys", [{"role": "user", "content": "q"}], TOOL_SPECS)
    assert resp.tool_calls and len(svc.requests) == 3


def test_a_slow_model_hands_over_to_the_next(monkeypatch):
    # gemini-flash-latest times out (as seen live: "unreachable: ReadTimeout"); the lite model answers.
    svc = FakeService()
    seen = []

    def post(url, json=None, headers=None, timeout=None):  # noqa: A002 - httpx signature
        seen.append((url.split("/models/")[1].split(":")[0], timeout))
        if "gemini-flash-latest" in url:
            raise httpx.ReadTimeout("slow", request=httpx.Request("POST", url))
        return svc(url, json=json, headers=headers, timeout=timeout)
    monkeypatch.setattr(httpx, "post", post)
    monkeypatch.setattr(providers, "_RETRY_WAITS", (0, 0))
    p = GeminiProvider("", "k")
    resp = p.complete("sys", [{"role": "user", "content": "q"}], TOOL_SPECS)
    assert resp.tool_calls and p.model == "gemini-flash-lite-latest"
    assert seen[0] == ("gemini-flash-latest", 20) and seen[1][0] == "gemini-flash-lite-latest"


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
def test_model_outage_is_an_error_not_a_scripted_answer(db, policy):  # noqa: F811
    # No stand-in answer: the error reaches the router, which tells the person the AI couldn't answer.
    with pytest.raises(LLMError):
        _ask(db, policy, "carla", "Tell me about the family picnic", Down("x"))


def test_missing_key_is_reported_as_not_configured(monkeypatch):
    from app.ai import providers
    import dataclasses
    monkeypatch.setattr(providers, "settings", dataclasses.replace(providers.settings, llm_provider="gemini", llm_api_key=""))
    with pytest.raises(providers.LLMNotConfigured):
        providers.make_provider()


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


def test_busy_model_hands_over_to_the_next(monkeypatch):
    svc = FakeService(statuses=[503])  # flash-latest is busy: hand over at once
    monkeypatch.setattr(httpx, "post", svc)
    monkeypatch.setattr(providers, "_RETRY_WAITS", (0, 0))
    monkeypatch.setattr(providers.time, "sleep", lambda s: None)
    g = GeminiProvider("", "k")
    resp = g.complete("sys", [{"role": "user", "content": "q"}], TOOL_SPECS)
    assert resp.tool_calls
    assert [r["url"].split("/models/")[1] for r in svc.requests] == [
        "gemini-flash-latest:generateContent", "gemini-flash-lite-latest:generateContent"]
    assert g.describe()["model"] == "gemini-flash-lite-latest"


def test_model_list_from_settings():
    assert GeminiProvider("gemini-2.5-flash, gemini-2.5-flash-lite", "k").models == ["gemini-2.5-flash", "gemini-2.5-flash-lite"]


def test_thinking_is_kept_minimal(fake):
    GeminiProvider("gemini-flash-latest,gemini-2.5-flash", "k").complete("s", [{"role": "user", "content": "q"}], TOOL_SPECS)
    assert fake.requests[0]["body"]["generationConfig"]["thinkingConfig"] == {"thinkingLevel": "minimal"}
    assert GeminiProvider._thinking("gemini-2.5-flash") == {"thinkingBudget": 0}


@needs_prolog
def test_real_models_answer_in_one_round_from_the_authorised_snapshot(db, policy, fake):  # noqa: F811
    from .test_ai import SECRETS
    ans = _ask(db, policy, "carla", "Tell me about the family picnic", GeminiProvider("", "k"))
    first = json.dumps(fake.requests[0]["body"])
    assert "DIARY DATA" in first and "mangoes" in first  # carla may read the picnic entry in full
    data_msg = next(c["parts"][0]["text"] for c in fake.requests[0]["body"]["contents"]
                    if c["parts"][0].get("text", "").startswith("DIARY DATA"))
    data = json.loads(data_msg.split("\n", 1)[1])
    assert data["owner_name"] == policy["owner"].display_name.split()[0]  # answers name the owner
    for secret in SECRETS.values():
        assert secret not in first  # entries she may not read never reach the model
    assert ans.tool_trace[0]["tool"] == "snapshot"
    assert ans.citations and ans.citations[0]["date"] == "2018-03-10"


@needs_prolog
def test_scope_and_new_chat(client, db, policy):  # noqa: F811
    from .conftest import login
    h = login(client, policy["owner"].email)
    s = client.get("/api/assistant/scope", params={"as_handle": "carla"}, headers=h).json()
    assert s["entries"] >= 1 and s["readable_entries"] >= 1 and "letters" in s
    first = client.post("/api/assistant/ask", headers=h, json={"question": "Tell me about the family picnic",
                                                               "as_handle": "carla"}).json()
    assert first["message_id"] and first["citations"][0]["kind"] == "text"
    rec = Recorder()
    from app.services import qa_service as qs
    qs.ask(db, policy["owner"], policy["owner"], "carla", "When was that?", TODAY, rec,
           history_after=first["message_id"])
    assert [m["role"] for m in rec.messages[0]] == ["user"]  # a new chat: no earlier turns
