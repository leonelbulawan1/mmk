"""Language-model providers with tool/function calling.

All providers share one neutral message format::

    {"role": "user", "content": str}
    {"role": "assistant", "content": str, "tool_calls": [{"id", "name", "args"}]}
    {"role": "tool", "tool_call_id": str, "name": str, "content": str(JSON)}

* ``AnthropicProvider`` - Anthropic Messages API (``tool_use`` blocks).
* ``OpenAIProvider``    - any OpenAI-compatible Chat Completions endpoint.
* ``GeminiProvider``    - Google Gemini's own REST API (free tier with a Google AI Studio
  key); keeps Gemini's thought signatures on tool calls.
* ``OfflineProvider``   - a deterministic, extractive tool-using agent that needs no
  network or API key.  It follows the same tool protocol, so the whole pipeline
  (authorisation, tools, citations, leak guard) is exercised identically.
"""
from __future__ import annotations

import json
import re
import sys
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

from ..config import settings


@dataclass
class ToolCall:
    id: str
    name: str
    args: dict[str, Any]
    extra: dict[str, Any] = field(default_factory=dict)  # provider data to send back unchanged (Gemini signatures)


@dataclass
class LLMResponse:
    text: str
    tool_calls: list[ToolCall] = field(default_factory=list)


class LLMError(RuntimeError):
    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status  # HTTP status from the model service, when there was one


class LLMNotConfigured(LLMError):
    """A real model is chosen (LLM_PROVIDER) but its key (LLM_API_KEY) is missing."""


# Busy or briefly failing services are retried; anything else (bad key, bad request) fails at once.
_RETRY_STATUS = {408, 409, 429, 500, 502, 503, 504}
_RETRY_WAITS = (1.5, 4.0)


def _post(url: str, body: dict, headers: dict, label: str, waits: tuple | None = None, timeout: float = 60):
    """POST with a short retry on rate limits and server errors. Raises LLMError with a safe message."""
    import httpx

    waits = _RETRY_WAITS if waits is None else waits
    last, status = "", None
    for attempt in range(len(waits) + 1):
        try:
            r = httpx.post(url, json=body, headers=headers, timeout=timeout)
        except httpx.HTTPError as exc:
            last, status = f"{label} unreachable: {type(exc).__name__}", None
        else:
            if r.status_code < 400:
                return r.json()
            detail = " ".join(r.text[:300].split())
            last, status = f"{label} returned {r.status_code}: {detail}", r.status_code
            if r.status_code not in _RETRY_STATUS:
                break
        if attempt < len(waits):
            print(f"[assistant] {last}; retrying", file=sys.stderr, flush=True)
            time.sleep(waits[attempt])
    raise LLMError(last, status)


class LLMProvider(ABC):
    name = "base"
    # Real models get everything the person may see in one message (one round trip); the built-in
    # model and test doubles search with the tools.
    prefers_snapshot = False
    def __init__(self, model: str):
        self.model = model

    @abstractmethod
    def complete(self, system: str, messages: list[dict], tools: list[dict]) -> LLMResponse: ...

    def describe(self) -> dict:
        return {"provider": self.name, "model": self.model}


# ---------------------------------------------------------------------------------------
class AnthropicProvider(LLMProvider):
    name = "anthropic"
    prefers_snapshot = True

    def __init__(self, model: str, api_key: str, base_url: str = ""):
        super().__init__(model or "claude-sonnet-5-5")
        if not api_key:
            raise LLMNotConfigured("LLM_API_KEY is required for the Anthropic provider")
        self._key = api_key
        self._url = (base_url or "https://api.anthropic.com").rstrip("/") + "/v1/messages"

    @staticmethod
    def _convert(messages: list[dict]) -> list[dict]:
        out: list[dict] = []
        for m in messages:
            if m["role"] == "user":
                out.append({"role": "user", "content": m["content"]})
            elif m["role"] == "assistant":
                blocks: list[dict] = []
                if m.get("content"):
                    blocks.append({"type": "text", "text": m["content"]})
                for tc in m.get("tool_calls", []):
                    blocks.append({"type": "tool_use", "id": tc["id"], "name": tc["name"], "input": tc["args"]})
                out.append({"role": "assistant", "content": blocks})
            elif m["role"] == "tool":
                block = {"type": "tool_result", "tool_use_id": m["tool_call_id"], "content": m["content"]}
                if out and out[-1]["role"] == "user" and isinstance(out[-1]["content"], list):
                    out[-1]["content"].append(block)
                else:
                    out.append({"role": "user", "content": [block]})
        return out

    def complete(self, system, messages, tools) -> LLMResponse:
        body = {"model": self.model, "max_tokens": 1024, "system": system, "messages": self._convert(messages),
                "tools": tools}
        data = _post(self._url, body, {"x-api-key": self._key, "anthropic-version": "2023-06-01"}, "Anthropic")
        text = "".join(b.get("text", "") for b in data.get("content", []) if b.get("type") == "text")
        calls = [ToolCall(b["id"], b["name"], b.get("input") or {})
                 for b in data.get("content", []) if b.get("type") == "tool_use"]
        return LLMResponse(text, calls)


# ---------------------------------------------------------------------------------------
class OpenAIProvider(LLMProvider):
    name = "openai"
    prefers_snapshot = True
    label = "LLM"
    default_url = "https://api.openai.com/v1"
    default_model = "gpt-4o-mini"

    def __init__(self, model: str, api_key: str, base_url: str = "", reasoning_effort: str = ""):
        super().__init__(model or self.default_model)
        if not api_key:
            raise LLMNotConfigured("LLM_API_KEY is required for this provider")
        self._key = api_key
        self._url = (base_url or self.default_url).rstrip("/") + "/chat/completions"
        self._effort = reasoning_effort

    def _tool_call_out(self, tc: dict, first: bool) -> dict:
        out = {"id": tc["id"], "type": "function", "function": {"name": tc["name"], "arguments": json.dumps(tc["args"])}}
        if tc.get("extra"):
            out.update(tc["extra"])
        return out

    @staticmethod
    def _tool_spec(t: dict) -> dict:
        fn: dict[str, Any] = {"name": t["name"], "description": t["description"]}
        # A tool without inputs is sent without "parameters" (Gemini rejects an object with no properties).
        if t["input_schema"].get("properties"):
            fn["parameters"] = t["input_schema"]
        return {"type": "function", "function": fn}

    def _convert(self, system: str, messages: list[dict]) -> list[dict]:
        out: list[dict] = [{"role": "system", "content": system}]
        for m in messages:
            if m["role"] == "assistant":
                msg: dict[str, Any] = {"role": "assistant", "content": m.get("content") or None}
                if m.get("tool_calls"):
                    msg["tool_calls"] = [self._tool_call_out(tc, i == 0) for i, tc in enumerate(m["tool_calls"])]
                out.append(msg)
            elif m["role"] == "tool":
                out.append({"role": "tool", "tool_call_id": m["tool_call_id"], "name": m.get("name", ""),
                            "content": m["content"]})
            else:
                out.append({"role": m["role"] if m["role"] in ("user", "assistant") else "user", "content": m["content"]})
        return out

    def complete(self, system, messages, tools) -> LLMResponse:
        body: dict[str, Any] = {
            "model": self.model, "messages": self._convert(system, messages),
            "tools": [self._tool_spec(t) for t in tools]}
        if self._effort:
            body["reasoning_effort"] = self._effort
        data = _post(self._url, body, {"Authorization": f"Bearer {self._key}"}, self.label)
        try:
            msg = data["choices"][0]["message"]
        except (KeyError, IndexError, TypeError) as exc:
            raise LLMError(f"{self.label} returned no answer") from exc
        calls = []
        for i, tc in enumerate(msg.get("tool_calls") or []):
            try:
                args = json.loads(tc["function"].get("arguments") or "{}")
            except json.JSONDecodeError:
                args = {}
            extra = {"extra_content": tc["extra_content"]} if tc.get("extra_content") else {}
            calls.append(ToolCall(tc.get("id") or f"call_{i}", tc["function"]["name"], args, extra))
        return LLMResponse(msg.get("content") or "", calls)


class GeminiProvider(LLMProvider):
    """Google Gemini through its own REST API (generateContent), key from Google AI Studio.

    * The key goes in the ``x-goog-api-key`` header. New AI Studio keys ("AQ." auth keys) are refused as
      ``Authorization: Bearer`` tokens, which the OpenAI-compatible endpoint needs; this header works for
      both the new and the older ("AIza") keys.
    * Gemini signs its tool calls ("thought signatures") and rejects a follow-up that drops them, so each
      signature is sent back on its call; a call without one gets Google's documented placeholder."""
    name = "gemini"
    prefers_snapshot = True
    default_url = "https://generativelanguage.googleapis.com/v1beta"
    # Tried in order: when one is busy (503), rate-limited (429) or unavailable (404), the next answers.
    default_models = ("gemini-flash-latest", "gemini-flash-lite-latest", "gemini-2.5-flash")
    SKIP_SIGNATURE = "skip_thought_signature_validator"

    def __init__(self, model: str, api_key: str, base_url: str = "", reasoning_effort: str = ""):
        # LLM_MODEL may list several models, comma-separated; empty means the defaults above.
        self.models = [m.strip() for m in (model or "").split(",") if m.strip()] or list(self.default_models)
        super().__init__(self.models[0])
        if not api_key:
            raise LLMNotConfigured("LLM_API_KEY is required for the Gemini provider")
        self._key = api_key.strip()
        base = (base_url or self.default_url).rstrip("/")
        if base.endswith("/openai"):  # an older setting pointed at the OpenAI-compatible path
            base = base[: -len("/openai")]
        self._base = base
        self._url = self._url_for(self.models[0])

    @staticmethod
    def _thinking(model: str) -> dict:
        # Little thinking: these answers are short and come from text already in hand, and thinking is slow.
        # 2.5 models take a token budget; newer ones take a level.
        return {"thinkingBudget": 0} if "2.5" in model and "pro" not in model else {"thinkingLevel": "minimal"}

    def _generate(self, model: str, body: dict, waits, timeout: float = 30):
        url, headers, label = self._url_for(model), {"x-goog-api-key": self._key}, f"Gemini ({model})"
        fast = {**body, "generationConfig": {**body["generationConfig"], "thinkingConfig": self._thinking(model)}}
        try:
            return _post(url, fast, headers, label, waits, timeout=timeout)
        except LLMError as exc:
            if exc.status != 400 or "think" not in str(exc).lower():
                raise
            return _post(url, body, headers, label, waits, timeout=timeout)  # model without that setting

    def _url_for(self, model: str) -> str:
        return f"{self._base}/models/{model}:generateContent"

    @staticmethod
    def _declaration(t: dict) -> dict:
        d: dict[str, Any] = {"name": t["name"], "description": t["description"]}
        if t["input_schema"].get("properties"):  # Gemini rejects an object with no properties
            d["parameters"] = t["input_schema"]
        return d

    def _contents(self, messages: list[dict]) -> list[dict]:
        out: list[dict] = []
        for m in messages:
            if m["role"] == "assistant":
                parts: list[dict] = []
                if m.get("content"):
                    parts.append({"text": m["content"]})
                for i, tc in enumerate(m.get("tool_calls", [])):
                    part: dict[str, Any] = {"functionCall": {"name": tc["name"], "args": tc["args"]}}
                    sig = (tc.get("extra") or {}).get("thoughtSignature")
                    if sig or i == 0:
                        part["thoughtSignature"] = sig or self.SKIP_SIGNATURE
                    parts.append(part)
                out.append({"role": "model", "parts": parts or [{"text": ""}]})
            elif m["role"] == "tool":
                try:
                    result = json.loads(m["content"])
                except (TypeError, ValueError):
                    result = {"result": m["content"]}
                if not isinstance(result, dict):
                    result = {"result": result}
                part = {"functionResponse": {"name": m.get("name", ""), "response": result}}
                # All results of one turn go back together, in one user message.
                if out and out[-1]["role"] == "user" and "functionResponse" in out[-1]["parts"][0]:
                    out[-1]["parts"].append(part)
                else:
                    out.append({"role": "user", "parts": [part]})
            else:
                out.append({"role": "user", "parts": [{"text": m["content"]}]})
        return out

    def complete(self, system, messages, tools) -> LLMResponse:
        body = {"systemInstruction": {"parts": [{"text": system}]},
                "contents": self._contents(messages),
                "tools": [{"functionDeclarations": [self._declaration(t) for t in tools]}],
                "generationConfig": {"temperature": 0.3, "maxOutputTokens": 2048}}
        data, error = None, None
        for i, model in enumerate(self.models):
            last = i == len(self.models) - 1
            try:
                # A busy or slow model hands over at once; only the last one is retried. Earlier models get a
                # shorter wait, so a slow one (ReadTimeout) leaves time for the next.
                data = self._generate(model, body, None if last else (), timeout=30 if last else 20)
                self.model = model  # the model that answered (shown with the answer)
                break
            except LLMError as exc:
                error = exc
                # status None: no answer at all (timeout, connection error) - also worth trying the next model.
                if (exc.status is not None and exc.status not in (404, 429, 500, 502, 503, 504)) or last:
                    raise
                print(f"[assistant] {model} unavailable ({exc.status or str(exc)}); trying {self.models[i + 1]}",
                      file=sys.stderr, flush=True)
        if data is None:
            raise error or LLMError("Gemini returned no answer")
        cands = data.get("candidates") or []
        if not cands:
            reason = (data.get("promptFeedback") or {}).get("blockReason", "no candidates")
            raise LLMError(f"Gemini returned no answer ({reason})")
        text, calls = [], []
        for i, p in enumerate((cands[0].get("content") or {}).get("parts") or []):
            if p.get("thought"):
                continue  # thinking summaries are not part of the answer
            if "functionCall" in p:
                fc = p["functionCall"]
                extra = {"thoughtSignature": p["thoughtSignature"]} if p.get("thoughtSignature") else {}
                calls.append(ToolCall(fc.get("id") or f"call_{i}", fc.get("name", ""), fc.get("args") or {}, extra))
            elif p.get("text"):
                text.append(p["text"])
        return LLMResponse("".join(text), calls)


# ---------------------------------------------------------------------------------------
NEUTRAL_ANSWER = "I'm not able to share anything about that from the diary."

_SENT = re.compile(r"(?<=[.!?])\s+")
_LETTER_Q = re.compile(r"\bletters?\b|\bsulat\b", re.I)
_ABOUT_ME_Q = re.compile(r"\b(?:about|mention(?:ed|s)?|of)\s+me\b|\btungkol\s+sa\s+akin\b|\bako\b", re.I)
_WORD = re.compile(r"[a-z0-9]+")
_STOP = frozenset("the a an of to and or in on at for with about did does do was were is are what when who how why "
                  "my your her his their she he they it me i you tell any anything know there".split())


class OfflineProvider(LLMProvider):
    """Deterministic extractive agent.  Uses only what the tools returned to it."""

    name = "offline"

    def __init__(self, model: str = "alaala-extractive-1"):
        super().__init__(model)

    def complete(self, system, messages, tools) -> LLMResponse:
        question = next((m["content"] for m in reversed(messages) if m["role"] == "user"), "")
        tool_msgs = [m for m in messages if m["role"] == "tool"]
        by_name = {m["name"]: json.loads(m["content"]) for m in tool_msgs}
        # Questions about the asker's letters, or about whether they are mentioned, have their own tools.
        if _LETTER_Q.search(question):
            if "my_letters" not in by_name:
                return LLMResponse("", [ToolCall("call_letters", "my_letters", {})])
            return LLMResponse(self._letters(by_name["my_letters"].get("letters", [])))
        if _ABOUT_ME_Q.search(question):
            if "entries_about_me" not in by_name:
                return LLMResponse("", [ToolCall("call_about_me", "entries_about_me", {})])
            return LLMResponse(self._about_me(by_name["entries_about_me"]))
        searched = [m for m in tool_msgs if m["name"] == "search_entries"]
        fetched = [m for m in tool_msgs if m["name"] == "get_entry"]
        if not searched:
            return LLMResponse("", [ToolCall("call_search", "search_entries", {"query": question})])
        if not fetched:
            results = json.loads(searched[-1]["content"]).get("results", [])
            if not results:
                return LLMResponse(NEUTRAL_ANSWER)
            return LLMResponse("", [ToolCall(f"call_get_{r['entry_id']}", "get_entry", {"entry_id": r["entry_id"]})
                                    for r in results[:3]])
        return LLMResponse(self._compose(question, [json.loads(m["content"]) for m in fetched]))

    @staticmethod
    def _letters(letters: list[dict]) -> str:
        if not letters:
            return NEUTRAL_ANSWER
        parts = []
        for lt in letters:
            if lt.get("status") == "released":
                parts.append(f"Here is the letter \"{lt['title']}\", written on {lt['date']}:\n\n{lt['text']} [{lt['date']}]")
            else:
                when = f" It opens on {lt['opens_on']}." if lt.get("opens_on") else " It will be released later."
                parts.append(f"There is a letter for you, \"{lt['title']}\", but it has not been released yet, so I "
                             f"can't show it.{when}")
        return "\n\n".join(parts)

    @staticmethod
    def _about_me(result: dict) -> str:
        n = int(result.get("count") or 0)
        if n == 0:
            return NEUTRAL_ANSWER  # never confirm or deny entries the person may not see
        dates = result.get("dates") or []
        listed = ", ".join(dates[:-1]) + f" and {dates[-1]}" if len(dates) > 1 else (dates[0] if dates else "")
        noun = "entry" if n == 1 else "entries"
        readable = int(result.get("readable") or 0)
        tail = ("Their contents are not shared with you." if readable == 0 else
                "You can ask about them to hear more." if readable == n else
                f"You may read {readable} of them; the contents of the others are not shared with you.")
        return f"Yes. The diary mentions you in {n} {noun}{f', dated {listed}' if listed else ''}. {tail}"

    @staticmethod
    def _best_sentences(text: str, terms: set[str], k: int = 2) -> str:
        from .tools import stems

        sentences = [s.strip() for s in _SENT.split(text) if s.strip()]
        scored = sorted(enumerate(sentences),
                        key=lambda p: (-len(terms & stems(_WORD.findall(p[1].lower()))), p[0]))
        chosen = sorted(scored[:k], key=lambda p: p[0])
        return " ".join(s for _, s in chosen)

    def _compose(self, question: str, views: list[dict]) -> str:
        from .tools import stems

        terms = stems(w for w in _WORD.findall(question.lower()) if w not in _STOP)
        parts: list[str] = []
        available = [v for v in views if v.get("available") is not False]

        def overlap(v: dict) -> int:
            blob = " ".join(str(v.get(k, "")) for k in ("title", "text", "summary")) + " " + " ".join(v.get("topics", []))
            return len(terms & stems(_WORD.findall(blob.lower())))

        relevant = [v for v in available if overlap(v) > 0] or available
        for v in relevant:
            if v.get("text"):
                parts.append(f"On {v['date']}, the diary says: \"{self._best_sentences(v['text'], terms)}\" [{v['date']}]")
            elif v.get("summary"):
                parts.append(f"An entry from {v['date']} is summarised as: {v['summary']} [{v['date']}]")
            elif v.get("access") == "existence":
                parts.append(f"There is an entry dated {v['date']}, but its contents are not shared with you.")
        if not parts:
            return NEUTRAL_ANSWER
        return "\n\n".join(parts)


def make_provider() -> LLMProvider:
    p = settings.llm_provider.strip().lower()
    if p == "anthropic":
        return AnthropicProvider(settings.llm_model, settings.llm_api_key, settings.llm_base_url)
    if p == "gemini":
        return GeminiProvider(settings.llm_model, settings.llm_api_key, settings.llm_base_url)
    if p == "openai":
        return OpenAIProvider(settings.llm_model, settings.llm_api_key, settings.llm_base_url,
                              settings.llm_reasoning_effort)
    return OfflineProvider()
