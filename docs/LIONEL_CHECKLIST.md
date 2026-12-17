# Arena — Lionel checklist (product / ops)

**Last updated:** 17 Dec 2026 · Supabase **phases 6–15** applied in production Supabase. **Phase 15** verified same day: `GET /api/llm-env` → `runtime.max_output_tokens: 1000` (portal); `env.max_output_tokens: null` (no `.env` override).

---

## 1. AI Models & Cost Control

| Item | Status | Evidence / gap |
| :--- | :---: | :--- |
| Review models across providers (Gemini, OpenAI, Claude) vs defaulting to expensive “thinking” models | 🟡 | In use: Gemini flash family via admin defaults (`gemini-3.6-flash`, `gemini-3.5-flash-lite` on real sessions). Catalog + manual add in admin. Not done: formal cross-provider review or OpenAI/Claude in the live path. |
| Test & benchmark minimum viable model per task | ❌ | No benchmark harness, eval set, or documented results in repo. |
| Separate RAG vs conversational models | ✅ | `purpose`: `chat` / `embedding` / `debrief`; `get_runtime_llm_settings()`; `/api/embeddings` vs chat defaults. |
| Dedicated embedding model for RAG uploads | ✅ | `api/embeddings.js` → Gemini embed (768d); coach embedding via `/api/embeddings`. |
| Cost-effective conversational model | ✅ | Production choice: flash-tier chat models; **Admin → Usage** shows per-session cost; manual `$/1M` math verified against provider pricing. Optional later: written benchmark doc comparing models. |
| Token cap / limit for runaway usage (+ cap vs current failures) | ✅ | Trainee monthly sessions + tokens (`phase8`/`phase9`); coach ingest caps by plan; per-reply cap **Admin → Models → Generation defaults** (`phase15`, `max_output_tokens` 1–8192, all chat providers in `/api/gemini`). Verified: `/api/llm-env` `runtime.max_output_tokens` tracks portal. `.env` `GEMINI_MAX_OUTPUT_TOKENS` is fallback only when DB/RPC unavailable. Intermittent `fetch failed` = connectivity/dev/API host, not limit logic. |
| Backend supports multiple LLM providers | 🟡 | Switchable: Gemini + Groq + DeepSeek + Kimi in `/api/gemini`. Live stack: Gemini only. Not done: OpenAI / Anthropic adapters; embeddings Gemini-only. |

---

## 2. Admin Portal (1–2 weeks)

| Item | Status | Evidence / gap |
| :--- | :---: | :--- |
| Build Admin Portal alongside Trainer/Trainee | ✅ | `/login/admin`, dashboard, models, users, plans, usage, libraries, **tickets**. |
| Trainer (coach) management UI — sign-ups, logins, support | ✅ | **Users** (search, role, plan, usage, password reset, **coach approval** column); **user detail** — approve/reject coach (`phase14`, `admin_set_coach_approval`), **login history** (`login_events`); `/signup/coach` → new coaches **pending** until approved; rejected/pending **Contact support** (`SupportInbox`). **Tickets** — coach/trainee threads (`phase12`/`phase13`, `AdminTickets`, styled status + thread UI). **Libraries** — failed ingests. Optional later: richer CRM beyond tickets. |
| Dynamic settings vs hard-coding | ✅ | Portal: provider, model catalog + defaults, `$/1M`, plan limits (coach + trainee), **max output tokens per reply** (`phase15`). API keys remain server env (by design). Coach/trainee caps from **Plans**; legacy `app_settings.limits` superseded by plans UI. |
| Admin selects models — separate embedding vs chat | ✅ | One default per purpose; runtime RPC drives server. Verified: `runtime.embedding_model` from DB vs unset `.env` embedding name. |
| Other parameters configurable via portal | ✅ | Same as dynamic settings scope for v1: business knobs in portal; secrets/infra in env. Generation defaults shipped + verified 12/17/2026. |
| Fetch/sync latest model list from providers | ❌ | Manual add + optional “Apply `.env`”; no provider list sync job. |

---

## 3. Token Logging & Upload Limits

| Item | Status | Evidence / gap |
| :--- | :---: | :--- |
| Token usage logging per conversation (cost / future billing) | ✅ | `phase6`–`phase10` applied. Per conversation: `tokens_input` / `tokens_output`, `llm_model`. `recordLlmUsage` on chat turns, session start, debrief. Verified 12/17/2026: **Admin → Recent sessions** shows in/out, model ids, est. cost — matches manual `$/1M` check. Legacy rows at `0` OK. **Embedding** ingest logged separately (`phase11_embedding_usage.sql`, **Admin → Usage** embedding block); not rolled into conversation session rows. Requires `SUPABASE_SERVICE_ROLE_KEY` on API for embed logging. |
| Test upload limits (files, paste, YouTube) for sweet spot | 🟡 | Enforced + tunable on Plans; no written speed/cost benchmark in repo. |
| Enforce upload cap (count, size, or both) | ✅ | MB/file, docs/lib, chunks/lib, max libraries; upload / paste / YouTube share limit helpers. |

---

## Summary Counts (Checklist Lines Only)

| Section | ✅ Done | 🟡 Partial | ❌ Undone |
| :--- | :---: | :---: | :---: |
| 1. AI Models & Cost | 4 | 2 | 1 |
| 2. Admin Portal | 6 | 0 | 1 |
| 3. Token & Upload | 2 | 1 | 0 |
| **Total** | **12** | **3** | **2** |

---

## Still open (for Lionel / backlog)

- Formal model benchmark + cross-provider review (OpenAI/Claude in path optional).
- Provider model list **sync** (not manual catalog only).
- Upload limit **sweet-spot** testing doc (limits already enforced).

---

## Deploy reminder (production VPS)

Pull latest `dev`, build frontend, **`pm2 restart arena-api`** at `/var/www/arena-app`. Confirm `.env`: `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (embedding usage logging). **Max output tokens** — set in **Admin → Models**; `GEMINI_MAX_OUTPUT_TOKENS` in `.env` optional fallback only.