# Design note: the three parts of MMK's AI

> **Team:** Leonel C. Bulawan (Project Manager) · Gabriel E. Liray (Lead Developer) · Kean Jayvee B. Gito (QA/Tester) · Robylyn U. Flores (UI/UX Designer)

The handout asks for three separate parts: a **model** that can think, **tools** that let it act, and **instructions** that tell it what to do without us. In MMK they live in three different places in the code, so each can be changed and tested on its own.

```
question ──► Prolog decides access FIRST (access_rules.pl)
               │  only authorised views are built (AuthorizedContext)
               ▼
           Assistant loop  ◄──►  MODEL (providers.py)
               │                    ▲
               │   tool calls       │  INSTRUCTIONS (SYSTEM_PROMPT in assistant.py)
               ▼                    │  + the owner's policy, already applied by Prolog
           TOOLS (tools.py) ────────┘
               │
               ▼
           leak guard + citation check ──► answer with dated citations
```

## 1. The model

| Setting | Provider | Model | When to use |
|---|---|---|---|
| `LLM_PROVIDER=offline` (default) | Built-in extractive agent (`OfflineProvider`) | `alaala-extractive-1` | Demos, tests and free hosting. Deterministic: it only arranges sentences the tools returned. No external service, no API key |
| `LLM_PROVIDER=gemini` | Google Gemini REST API, `generateContent` (`GeminiProvider`) | `gemini-flash-latest`, then `gemini-flash-lite-latest`, then `gemini-2.5-flash` when one is busy (`LLM_MODEL`, comma-separated) | Natural answers on Google's free tier (key from Google AI Studio). The key goes in `x-goog-api-key`, so new "AQ." keys work. Keeps Gemini's thought signatures on tool calls |
| `LLM_PROVIDER=anthropic` | Anthropic Messages API (`AnthropicProvider`) | `claude-sonnet-5-5` (`LLM_MODEL`) | Natural, fluent answers |
| `LLM_PROVIDER=openai` | Any OpenAI-compatible endpoint (`OpenAIProvider`) | set `LLM_MODEL`, `LLM_BASE_URL` | Other hosted or local models |

All three implement the same interface, `LLMProvider.complete(system, messages, tools)`, so the rest of the system does not know or care which model is used.

**Why the default is an offline model.** It cannot invent anything: every sentence it writes comes from a tool result. That makes the access tests exact and reproducible, and the app works without paying for an API. A hosted model can be switched on with one setting; the same tools, instructions and guards apply.

## 2. The tools

The model never reads the vault. It can only call these functions (`backend/app/ai/tools.py`). They work on `AuthorizedContext`: views of the entries, already cut down to the level Prolog allowed, built **before** the model is called. `AuthorizedContext.call(name, args)` is the only door: the assistant loop sends every tool call the model makes through it, and nothing else.

### The three core tools

Each has a typed input and a typed output (Pydantic models in `tools.py`). Arguments are validated before the tool runs; a wrong type, a missing argument or an *extra* argument returns `{"error": "Invalid arguments"}` and nothing else. Access is reported in one vocabulary: **`existence`**, **`summary`**, **`full`** or **`denied`** (Prolog's `verbatim` is shown to the model as `full`, and `none` as `denied`).

| Tool | Input | Output | Never returns |
|---|---|---|---|
| `search_entries` | `SearchEntriesInput`: `query` (text, up to 500 characters), `from_date?`, `to_date?` (`YYYY-MM-DD`) | `SearchEntriesOutput`: `results` (up to 8 × `{entry_id, date, access}`), `count` | Any content. Only text the asker may see is searchable, so an existence-only or denied entry can never match a word inside it |
| `check_access` | `CheckAccessInput`: `entry_id` (integer) | `CheckAccessOutput`: `{entry_id, access}` with `access` = `existence` / `summary` / `full` / `denied` | Why. A missing entry and a denied one both answer `denied` |
| `get_entry` | `GetEntryInput`: `entry_id` (integer) | `GetEntryOutput`: `available`, `entry_id`, `date`, `kind`, `access`, and by level: `summary` + `topics` (summary), `title` + `text` (full) | Anything above the level. A refused entry returns exactly `{"available": false, "access": "denied", "message": "This entry is not available."}`, the same as an id that does not exist |

**`check_access` asks the Prolog rules at the moment it is called.** `qa_service.build_context` gives the context a `decide` function that runs the rules (`AccessEngine.decide`, the same `decision/5` predicate in `access_rules.pl` that built the views; a repeat inside one request is answered from the Prolog cache). The answer is then capped by what was prepared for this person, so a letter to someone else is `denied` even if the rules would let its recipient read it. If the engine fails, the answer is `denied`.

**`get_entry` calls `check_access` first** and refuses anything `denied`. If the rules now allow less than the view was built at, the entry is cut down to the lower level before it is returned. Only entries returned at `summary` or `full` can be cited (`AuthorizedContext.retrieved`).

### Two helper tools

| Tool | What it returns | Never returns |
|---|---|---|
| `entries_about_me()` | How many of the asker's permitted entries mention them, and their dates | Content; nothing at all if the asker's name is ambiguous (`AmbiguousName`) |
| `my_letters()` | The asker's own letters: full text when released, otherwise the title and the opening date | Anyone else's letters; the text of an unreleased letter |

### No path around the tools

| What could go around them | Why it cannot |
|---|---|
| The AI code opening the database | Nothing in `backend/app/ai/` imports the database, the models, the services or a database driver (checked by a test that reads the imports) |
| Full entries left in memory | `AuthorizedContext` holds only the filtered views; the full `Entry` objects are dropped once the views are built (checked by a test that walks every field) |
| The model naming another function | Only the five names above run; anything else returns `Unknown tool` |
| The one-block summary sent to Gemini, Claude or OpenAI models (`snapshot`) | It is assembled by calling `get_entry` for each entry, `my_letters` and `entries_about_me`, so the same checks and refusals apply. If it would be too large, it is not sent and the model uses the tools one call at a time |

## 3. The instructions

**Standing rules** (`SYSTEM_PROMPT` in `backend/app/ai/assistant.py`), sent with every request:

1. Answer only from what the tools return; never guess or use outside knowledge.
2. Search first, then read the entries you rely on.
3. Cite every factual statement with the entry date, like `[2019-05-14]`.
4. Respect access levels: existence = only that it exists; summary = only the summary; full = may quote; denied = does not exist for you.
5. If nothing relevant comes back, give the neutral reply and do not hint at hidden entries or mention policies.
6. "Did he write about me?": give only the number of entries and their dates.
7. Letters: quote a released letter in full; for an unreleased one, say so and give its opening date.
8. Speak *about* the owner in the third person; never claim to be the owner or write in their voice.
9. Be warm, brief and respectful; answer in the language of the question.

**The owner's policy** is the other half of the instructions. It is not pasted into the prompt for the model to obey; it is compiled to Prolog and enforced **before** the model sees anything, so a model that ignores its instructions still cannot reach what the policy hides.

## Guards around the model

| Guard | Where | What it does |
|---|---|---|
| Decide first | `qa_service.build_context` | Prolog decisions are made before any content is loaded; views are rendered at the permitted level and the full entries are discarded |
| No model when nothing is allowed | `Assistant.ask` | If the asker may see nothing, the model is never called; the neutral reply is returned |
| Leak guard | `LeakGuard` | Holds SHA-256 fingerprints of every sentence the asker may not see; any outgoing message containing one is stopped and the neutral reply is returned |
| Citation check | `Assistant._finalize` | Keeps only citations to entries whose content was actually retrieved at summary or verbatim level |
| Integrity gate | `services/integrity.py` | If the entry or policy hash chain fails, nothing is released (`TamperDetected`) |
| Audit | `audit_log` | Every question records which entries were authorised, retrieved and cited |

## How it is tested

| Test file | What it proves |
|---|---|
| `tests/test_ai_tools.py` | The three core tools: each spec matches its typed input; outputs have their declared types; bad or extra arguments are refused; `check_access` returns existence, summary, full and denied and asks the rules on every call; the rules have the last word (less access, no access, engine failure); `get_entry` refuses denied, missing and other people's letters identically; no import path from `app/ai` to the database; no full entry in the context; a model calling made-up tools gets nothing; the one-block summary is built from `get_entry` |
| `tests/test_ai.py` | Tools, citations, existence/summary limits, an adversarial "greedy" model that tries to fetch every id, the leak guard, letters reaching only their recipient |
| `tests/test_handout_scenarios.py` | The handout's Maria table, end to end, including that hidden text never reaches the model |
| `tests/test_typed_exceptions.py` | `AccessDenied`, `TamperDetected` and `PolicySyntaxError` lead to the safe action |


## Reliability

* Rate limits and server errors (408, 409, 429, 5xx) are retried twice (after 1.5 s and 4 s); a bad key or bad request fails at once.
* If the model still fails, or no key is set, the question is answered by the built-in model with the same tools and access checks. The answer is marked `"fallback": true`, the page shows "Basic answer", and an `assistant.fallback` audit event records why.
* Follow-ups: the last 4 questions and answers of the same person are sent along, so "When was that?" works. An earlier answer the current policy would no longer allow is left out.

## Speed

* Real models (Gemini, Anthropic, OpenAI-compatible) receive everything the person may see, already rendered at its authorised level by `AuthorizedContext`, in one "DIARY DATA" message, so most answers need a single round trip instead of search → read → answer. The leak guard checks that block before it is sent. Diaries larger than about 60,000 characters use the search tools instead. The built-in model always uses the tools.
* Gemini runs with minimal thinking (`thinkingLevel: minimal`, or `thinkingBudget: 0` on 2.5 models), a 30-second timeout per request, and a busy model hands over to the next at once.
