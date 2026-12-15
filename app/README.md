# Patient messages app

The Next.js app for the [Patient Messages Kit](../README.md).

## Setup

```bash
cp .env.example .env.local
npm install
npm run dev
```

Open http://localhost:3000. Without a Sully key the app runs in **demo mode**: the 8 sample messages replay a recorded live run (Text to JSON's read and M1's draft), and no Sully request is sent. Your own messages need keys.

| Variable | What it does |
|---|---|
| `SULLY_ACCOUNT_ID`, `SULLY_API_KEY` | Your Sully API credentials from [dashboard.api.sully.ai](https://dashboard.api.sully.ai). Leave the key empty for demo mode. |
| `SULLY_API_BASE_URL` | `https://api.sully.ai` |
| `SESSION_SECRET` | Signs the session cookie. Use `openssl rand -hex 32`. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The admin account created on first run. |

Edit these for your clinic:

| File | What it holds |
|---|---|
| [`config/clinic.json`](config/clinic.json) | Clinic name, phone, nurse line, hours, the fixed get-care-now replies, the safety and crisis lines (English and Spanish) |
| [`config/red-flags.json`](config/red-flags.json) | The urgency rules. Have your clinical leads own this file. |
| [`config/medicines.json`](config/medicines.json) | Medicine names the "no new medicine" check knows |
| [`config/terms.json`](config/terms.json) | Synonyms for symptoms and readings ("chest tightness" is chest pain) |

## Logins

| Role | Default login | Can do |
|---|---|---|
| Admin | `admin@example.com` / `change-me` | Manage provider accounts, view every inbox (read only) |
| Provider | `dr.rivera@example.com` / `change-me` | Add messages, read and draft, edit, send or hand on, export the audit CSV |

Change both passwords before anyone else can reach the app.

## Where things are

| Path | What it is |
|---|---|
| `lib/parse.ts` | The message into sentences M1, M2 ...; the chart snapshot into lines C1, C2 ... under their headings |
| `lib/extract.ts` | The Text to JSON schema (asks, symptoms with has or denies, medicines, home readings, exact words) and the plain-code read of its answer |
| `lib/urgency.ts` | The urgency rules from `config/red-flags.json` |
| `lib/draft.ts` | M1's prompt, the fixed replies and footers, and every plain-code check on the draft |
| `lib/pipeline.ts` | The run: read, urgency, draft, the one rewrite; decisions and the audit log |
| `app/api/messages/export` | The audit CSV |
| `scripts/eval.py` | The live eval against `test-data/messages/*/expected.json` |

Records are stored as JSON under `data/` (gitignored). Use a real database before real patient data.
