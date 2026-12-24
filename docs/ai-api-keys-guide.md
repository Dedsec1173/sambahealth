# Samba Health — AI API keys & cost guide (get the assistant live)

This is the **"do it now"** guide: create a key, paste three variables into
Railway, and the companion starts answering for real. It also answers the money
question — **you can run this for free, and you never have to pay to start.**

> Companion code + operations: [`docs/ai-companion-setup.md`](ai-companion-setup.md).
> This file is only about getting a key and what it costs.

---

## 0. The 60-second answer

- **You do NOT have to pay** to make the assistant work. **Groq** gives a free
  key with no credit card, and it is OpenAI-compatible, so it works with this
  code with zero changes.
- **You only ever pay the AI provider** (Groq/OpenAI/DeepSeek). Patients are
  never charged, and there is no per-seat or per-app fee anywhere in this code.
- **No key = no assistant.** Until you set one, the app shows
  `AI · unavailable` with an honest message. It will **not** fall back to
  prewritten answers — that is deliberate.
- Budget at this scale is roughly **$0–$2/month** for a pilot. A single patient
  question costs a fraction of a cent.

---

## 1. Pick a provider

| Provider | Must you pay? | Card needed? | Best for | `AI_BASE_URL` |
| --- | --- | --- | --- | --- |
| **Groq** ⭐ start here | **No — free tier** | No | Going live today; very fast | `https://api.groq.com/openai/v1` |
| **OpenRouter** | Free models available; paid for the rest | No (for `:free` models) | One key, many models | `https://openrouter.ai/api/v1` |
| **Google Gemini** | Free tier exists but is limited | Sometimes | Long context | `https://generativelanguage.googleapis.com/v1beta/openai/` |
| **OpenAI** | **Yes — paid** | Yes | Best tool-calling quality | `https://api.openai.com/v1` |
| **DeepSeek** | **Yes — paid, but very cheap** | Yes | Lowest paid cost | `https://api.deepseek.com` |

**Recommendation:** start on **Groq free** to get the assistant live and verified
today. If answer quality or tool-calling ever disappoints, switch to **OpenAI**
(it is three variables, no code change) — the free key stays useful for staging.

⚠️ Free tiers and prices change often. The numbers below were checked in
**October 2026** — always confirm on the provider's own page (links in §7).

---

## 2. Groq — free, no card (recommended first)

1. Open **<https://console.groq.com/>** → **Sign up** (Google/GitHub/email).
2. Left menu → **API Keys** (<https://console.groq.com/keys>) → **Create API Key**.
3. Name it `samba-production`, click **Create**, and **copy the key now** — it
   starts with `gsk_` and is shown **only once**. If you lose it, delete it and
   make another.
4. Pick a model that supports **tool calling**. Start with
   `llama-3.3-70b-versatile`. The exact list and your rate limits are on
   **<https://console.groq.com/docs/rate-limits>** (free tier is rate-limited
   per minute and per day, but that is plenty for a pilot).
5. Set the three variables (§5) and redeploy. Done — the badge turns
   `AI · live`.

**Cost:** $0. When you outgrow the free rate limits, Groq has paid plans — you
add billing later, nothing in the code changes.

---

## 3. OpenRouter — one key, many models

1. Open **<https://openrouter.ai/>** → **Sign in** → **Keys**
   (<https://openrouter.ai/keys>) → **Create Key**.
2. Copy the key (starts with `sk-or-v1-...`). No credit card is needed to use
   the **`:free`** models — their model ids end in `:free`
   (e.g. `meta-llama/llama-3.3-70b-instruct:free`). Browse them at
   <https://openrouter.ai/models?max_price=0>.
3. **Important:** free models are rate-limited. Per OpenRouter's FAQ you get
   about **50 free requests/day**; adding **$10 of credits** raises the free
   limit to **1000/day** and unlocks paid models.
4. Pick a free model that supports tool calling, set the variables (§5).

**Cost:** $0 on `:free` models. Optional $10 one-off credit to lift the limit.
Note: free models can be slower and occasionally unavailable at peak hours — the
app will honestly say `AI · unavailable` rather than invent an answer.

---

## 4. OpenAI — paid, best quality

1. Open **<https://platform.openai.com/signup>** → create the account.
2. **Billing → Add payment method**, then add a small prepaid balance (e.g. $5).
   ⚠️ A ChatGPT Plus subscription is **not** API access — the API is billed
   separately from your card.
3. **API keys → Create new secret key**, name it, copy it (`sk-...`), and store
   it immediately.
4. Use model `gpt-4o-mini` (cheapest tier with reliable tool calling).
   Optionally set a **monthly budget** in Billing so it can never surprise you.

**Cost:** paid from the first token, but tiny — see §6. Set a hard spend limit;
that is the single best protection.

**DeepSeek** works the same way (pay-as-you-go, prepaid balance) at a very low
per-token price; the key comes from <https://platform.deepseek.com/> and the base
URL is `https://api.deepseek.com`.

**Google Gemini** offers a free tier via <https://aistudio.google.com/apikey> and
documents OpenAI compatibility at
<https://ai.google.dev/gemini-api/docs/openai>. Be aware the free tier has been
tightened over time (some models now report a 0 free limit and may require
enabling billing on the project) — treat it as "free, but check before relying
on it".

---

## 5. Set it up in Railway (the only step that touches your app)

Railway → your service → **Variables** → add exactly these three:

```
AI_API_KEY   = <paste the key from whichever provider you chose>
AI_BASE_URL  = https://api.groq.com/openai/v1
AI_MODEL     = llama-3.3-70b-versatile
```

Swap `AI_BASE_URL` / `AI_MODEL` for the provider you picked (§1). Everything is
optional beyond those three:

| Variable | Default | Set it when |
| --- | --- | --- |
| `AI_DAILY_MESSAGE_LIMIT` | `40` | You want a tighter/looser per-patient daily cap |
| `AI_MAX_TOKENS` | `700` | You want shorter (cheaper) answers |
| `AI_TIMEOUT_MS` | `30000` | The provider is slow |
| `AI_TEMPERATURE` | `0.4` | You want it more factual (lower) or looser (higher) |
| `AI_TOKENS_PER_MINUTE` | `0` (off) | Your plan has a tokens-per-minute cap (e.g. `8000`): the server paces itself under it |
| `AI_FALLBACK_MODELS` | empty | Patients see "busy": list backup models (comma separated) to use when the main one is full |

Then **redeploy**. There is no code change and no new dependency.

> Local testing (no Railway needed):
> ```bash
> cd backend
> AI_API_KEY=... AI_BASE_URL=https://api.groq.com/openai/v1 \
> AI_MODEL=llama-3.3-70b-versatile SEED_DEMO=true node server.mjs
> ```

---

## 6. Does it cost, and how much?

**Only the provider charges you.** There is nothing else to pay — no per-patient
fee, no per-app fee, no extra service in this project.

Rough cost of **one patient question** (the app sends the patient's record, up
to 3 tool rounds, and caps the answer):

- ~2,000–3,000 input tokens, ~300–500 output tokens per turn.
- At **GPT-4o-mini** (~$0.15 / 1M input, ~$0.60 / 1M output), that is about
  **$0.0006 per question** → **≈ $0.60 per 1,000 questions**.
- **Groq free tier:** $0 for pilot-level traffic.
- **DeepSeek:** even cheaper per token than GPT-4o-mini.

| Your monthly volume | Rough cost on a paid budget model | On Groq free |
| --- | --- | --- |
| 100 questions | ≈ $0.06 | $0 |
| 1,000 questions | ≈ $0.60 | $0 (within rate limits) |
| 10,000 questions | ≈ $6 | May exceed free limits |

**How to keep it near zero**
- Set a **hard spend limit** in the provider's billing page.
- Keep `AI_DAILY_MESSAGE_LIMIT` at `40` (or lower) — the server enforces it and
  the cap is what stops a runaway bill.
- Keep `AI_MAX_TOKENS` modest (answers stay short and cheap anyway).
- Use Groq free for staging and the paid key only in production.

---

## 7. Verify it is really working

After redeploy, the **boot log** must show:

```
AI companion: live (model llama-3.3-70b-versatile via https://api.groq.com/openai/v1)
```

Then check `GET /health/details` (with `HEALTH_TOKEN` as a Bearer token) →
`"ai": { "configured": true, ... }`, and ask a real question:

```bash
curl -s -X POST https://YOUR-APP.up.railway.app/v1/companion \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"prompt":"What do my lab results say?"}'
```

Success looks like `"engine":"llm"` **and** a non-empty `"toolsUsed"` (proof the
model read the patient's record). In the app, the badge reads **`AI · live`**.

If it still says `AI · unavailable`, the key did not reach the process — check
for a typo, or that you edited the same environment you deployed.

---

## 8. Key safety (do this — it is a medical app)

- **Never commit a key** and never paste it into a screenshot, issue or chat.
  Keys live only in Railway variables (and your local shell).
- **Use separate keys** for staging and production, so you can revoke one
  without breaking the other.
- **Rotate** immediately if a key ever leaks (provider console → revoke → create
  new → update Railway).
- The server **never logs or returns the key** — `/health/details` (token-gated) only exposes
  `{configured, model, baseUrl}`, never the secret.
- Free/consumer chat subscriptions (e.g. ChatGPT Plus) are **not** API keys and
  cannot be used here.

---

## 9. Troubleshooting (key edition)

| What you see | Cause | Fix |
| --- | --- | --- |
| Badge `AI · unavailable`, boot log says `not configured` | `AI_API_KEY` missing/unset | Add it in Railway, redeploy |
| `503 AI_PROVIDER_UNREACHABLE` | Wrong `AI_BASE_URL` | Copy it exactly from §1 (include `/v1` where shown) |
| `502 AI_PROVIDER_ERROR` | Wrong `AI_MODEL` id, or key revoked | Use the provider's exact model id; re-create the key |
| `429 AI_RATE_LIMITED_UPSTREAM` | Free-tier rate limit hit | Wait, or add credits / switch provider |
| Answers ignore the record (`toolsUsed` empty) | Model too small for tool calling | Use a larger/instruct model (e.g. `llama-3.3-70b-versatile`) |
| `Incorrect API key` in logs | Key copied with extra spaces | Re-paste cleanly |

---

## 10. Finalise checklist

1. [ ] Create the key at the provider you chose (§2/§3/§4).
2. [ ] Set `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL` in Railway (§5).
3. [ ] Redeploy; boot log shows `AI companion: live …`.
4. [ ] `/health/details` shows `ai.configured: true` (with `HEALTH_TOKEN`).
5. [ ] Ask one question in the app; badge shows `AI · live` and `toolsUsed` is non-empty.
6. [ ] Set a provider **spend limit** and confirm `AI_DAILY_MESSAGE_LIMIT`.
7. [ ] Store the key in your password manager; keep staging and prod keys separate.
8. [ ] Optional: switch to OpenAI later for quality — three variables, no code change.

## 11. Sources

- Groq console / keys — <https://console.groq.com/keys>
- Groq rate limits — <https://console.groq.com/docs/rate-limits>
- OpenRouter keys — <https://openrouter.ai/keys> · pricing —
  <https://openrouter.ai/pricing> · FAQ (free-model limits) —
  <https://openrouter.ai/docs/faq>
- OpenAI pricing — <https://platform.openai.com/docs/pricing> · keys —
  <https://platform.openai.com/api-keys>
- DeepSeek pricing — <https://api-docs.deepseek.com/quick_start/pricing>
- Gemini OpenAI compatibility —
  <https://ai.google.dev/gemini-api/docs/openai> · keys —
  <https://aistudio.google.com/apikey>

_Free tiers, model ids and prices are set by the providers and change without
notice — re-check the pages above before you rely on a number._
