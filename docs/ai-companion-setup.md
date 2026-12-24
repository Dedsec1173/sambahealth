# AI companion — provider setup & operations (WS-3)

The patient "Health companion" is a **real AI agent**: `backend/ai.mjs` calls an
OpenAI-compatible `/chat/completions` endpoint, lets the model choose its own
record tools, and returns the generated answer. There is **no canned/rule-based
answer path** — if no provider is configured, the assistant reports itself
unavailable instead of printing a script.

This guide covers picking a provider, the env vars, how to verify it is actually
live, and the production items that are still open.

> **Just want to switch it on and know the cost?** Follow
> [`docs/ai-api-keys-guide.md`](ai-api-keys-guide.md) — step-by-step key creation
> per provider, free vs paid, exact Railway variables, and a worked cost example.

---

## 1. Pick a provider

The agent is provider-agnostic — anything that speaks the OpenAI
`/chat/completions` shape works. Only `AI_BASE_URL`, `AI_MODEL` and `AI_API_KEY`
change.

| Provider | `AI_BASE_URL` | Example `AI_MODEL` | Notes |
| --- | --- | --- | --- |
| **Groq** (recommended to start) | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` | Generous free tier, very fast |
| **OpenAI** | `https://api.openai.com/v1` | `gpt-4o-mini` | Strongest tool-calling reliability |
| **OpenRouter** | `https://openrouter.ai/api/v1` | `openai/gpt-4o-mini` | One key, many models |
| **Local / gateway** | e.g. `http://127.0.0.1:11434/v1` | your model | Any OpenAI-compatible server |

Notes:

- **Tool calling must be supported.** The agent relies on `tools` / `tool_calls`.
  Small models that cannot emit tool calls will still answer, just without
  reading the record — prefer a 70B-class or GPT-4o-class model.
- The model name is passed straight through, so it must be the provider's exact
  model id.

## 2. Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `AI_API_KEY` | *(unset)* | **The on/off switch.** Unset → assistant reports unavailable. |
| `AI_BASE_URL` | `https://api.openai.com/v1` | Provider endpoint (no trailing slash needed). |
| `AI_MODEL` | `gpt-4o-mini` | Model id. |
| `AI_TIMEOUT_MS` | `30000` | Hard per-request timeout (fetch AbortController). |
| `AI_MAX_TOKENS` | `700` | Cap on the generated answer. |
| `AI_TEMPERATURE` | `0.4` | Lower = more factual, less creative. |
| `AI_MAX_STEPS` | `3` | Max tool-calling rounds before the model must answer. |
| `AI_MAX_HISTORY` | `6` | Prior turns sent to the model. |
| `AI_RATE_LIMIT_RETRIES` | `2` | Retries after a provider 429, waiting as long as it asks. |
| `AI_RATE_LIMIT_MAX_WAIT_MS` | `20000` | Longest wait before telling the patient the assistant is busy. |
| `AI_TOKENS_PER_MINUTE` | `0` (off) | The provider's per-minute token quota for one model (e.g. `8000`). The server paces its requests under it instead of getting a 429. |
| `AI_FALLBACK_MODELS` | empty | Comma-separated backup models, tried in order when the main model is rate limited. Most providers give each model its own quota. |
| `AI_THREAD_MAX_TURNS` | `40` | Turns kept per persisted thread. |
| `AI_DAILY_MESSAGE_LIMIT` | `40` | Per-patient per-UTC-day message cap. |

All values are clamped to safe ranges, so a typo cannot disable a guardrail.

**Never** log or commit `AI_API_KEY`. The API only ever reports
`{ configured, model, baseUrl, maxTokens, dailyMessageLimit }` — never the key.

## 3. Railway (production)

1. Railway → your service → **Variables**.
2. Add `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` (leave the rest at defaults unless
   you have a reason).
3. Redeploy. The boot log must show:

   ```
   AI companion: live (model <model> via <base-url>)
   ```

   If it prints `AI companion: not configured …`, the variables did not reach the
   process (check for a typo or a different environment).

4. Confirm with `GET /health/details` (requires `HEALTH_TOKEN`, sent as a Bearer token) → look for:

   ```json
   "ai": { "configured": true, "model": "…", "baseUrl": "…", "maxTokens": 700, "dailyMessageLimit": 40 }
   ```

## 4. Verify it is genuinely live

The in-app badge reads **`AI · live`** once the server reports a configured
provider **and** a request has succeeded. `AI · unavailable` (with the real
message) means the provider is not configured or the call failed — never a
scripted answer.

From the command line (sign in first to get a bearer token):

```bash
# Non-streaming
curl -s -X POST https://YOUR-APP.up.railway.app/v1/companion \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"prompt":"What do my lab results say?"}'
```

A live answer looks like:

```json
{
  "reply": "…your last renal panel shows creatinine at 78 umol/L… This is an explanation from your record, not a diagnosis, and it does not replace your clinician.",
  "engine": "llm",
  "language": "en",
  "emergency": [],
  "toolsUsed": ["get_my_labs"],
  "model": "llama-3.3-70b-versatile",
  "guardrailCorrected": false
}
```

`"engine": "llm"` plus at least one entry in `toolsUsed` proves the model read
the patient's own record. An empty `toolsUsed` is not necessarily wrong (a
greeting needs no tool), but a clinical question with no tool call usually means
the chosen model cannot do tool calling.

Streaming (SSE) clients can use `POST /v1/companion/stream`:

```bash
curl -sN -X POST https://YOUR-APP.up.railway.app/v1/companion/stream \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"prompt":"What medicines am I on?"}'
# data: {"delta":"Your "}
# data: {"delta":"record …"}
# data: {"done":true,"engine":"llm","toolsUsed":["get_my_medications"],…}
```

## 5. Endpoints

| Endpoint | Auth | Purpose |
| --- | --- | --- |
| `POST /v1/companion` | patient bearer | One live turn. Returns the answer + engine/tools metadata. |
| `POST /v1/companion/stream` | patient bearer | Same, streamed as SSE `data:` frames. |
| `GET /v1/companion/thread` | patient bearer | The persisted conversation + `configured`/`model`. |
| `DELETE /v1/companion/thread` | patient bearer | Clears the persisted conversation. |

Threads live in the `companionThreads` store collection (one document per patient
phone, `_id` = phone) and persist through the WS-2 store layer.

## 6. Failure behaviour (by design)

| Situation | Response | `engine` |
| --- | --- | --- |
| No `AI_API_KEY` on the server | `503 AI_NOT_CONFIGURED` | `null` |
| Provider unreachable / timeout | `503 AI_PROVIDER_UNREACHABLE` | `null` |
| Provider HTTP error | `502 AI_PROVIDER_ERROR` | `null` |
| Provider rate-limited (429) | `429 AI_RATE_LIMITED_UPSTREAM` | `null` |
| Provider returned nothing | `502 AI_EMPTY_RESPONSE` | `null` |
| Patient hit the daily cap | `429 AI_DAILY_LIMIT` | — |
| Empty message | `400 AI_EMPTY_PROMPT` | — |
| Message over 2000 chars | `413 AI_PROMPT_TOO_LONG` | — |

On the streaming route, a failure that happens **before** the first frame is a
normal JSON `503`; a failure **after** streaming starts arrives as an SSE
`{"error":…,"code":…}` frame. In every case the client shows the honest error —
there is no fallback to prewritten text.

## 7. Production hardening still open (ordered by risk)

1. **Clinical review of the system prompt and guardrails.** `ai.mjs` spells out
   explain-don't-diagnose, record-only grounding, red-flag escalation and the
   disclaimer, and an output guardrail does one corrective pass on diagnostic
   phrasing. Have a clinician sign off before scaling to real patients.
2. **Real-provider evaluation.** Everything here was verified against a local
   mock provider; run a held-out set of real questions against Groq/OpenAI and
   check tool-calling reliability, hallucination rate and language matching.
3. **Streaming in the Flutter client.** The SSE route is verified by curl; the
   Flutter screen consumes the non-streaming endpoint. Wiring `companion_screen`
   to SSE is a UI follow-up.
4. **Cost/abuse controls.** The daily cap, `max_tokens` and history limit are in
   place. Add per-IP throttling and alerting on provider 429s before opening the
   feature widely.
5. **Data minimisation.** Only the patient's own record is sent, but the whole
   context is included on every turn. Trim to the fields the tool call actually
   needs as the record grows.
6. **Multi-instance safety.** The thread writes follow the WS-2 single-writer
   model — run exactly one instance until per-entity writes are added.

## 8. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Badge stuck on `AI · unavailable` | `AI_API_KEY` missing | Set the variable and redeploy. |
| `503 AI_PROVIDER_UNREACHABLE` | Wrong `AI_BASE_URL`, or egress blocked | Check the URL; confirm the host is reachable from Railway. |
| `502 AI_PROVIDER_ERROR` | Wrong `AI_MODEL`, or provider rejected the request | Use the provider's exact model id; check the `[ai]` server log line. |
| Answers ignore the record | Model lacks tool-calling | Use a larger/instruct model. |
| Everything is in English for a French user | Short/unclear French input | The model is also told to match the user's language; longer input detects more reliably. |
| `429 AI_DAILY_LIMIT` unexpectedly | Cap reached for the UTC day | Raise `AI_DAILY_MESSAGE_LIMIT`, or wait for the reset. |
