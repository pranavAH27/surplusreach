# SurplusReach

An AI-assisted platform that connects food donors, NGOs and volunteers so surplus food reaches people the same day.

**Stack:** React + Vite + React Leaflet · FastAPI + SQLAlchemy · MySQL · Firebase Authentication · OpenStreetMap · Gemini API

## Roles

| Role | What they do |
|---|---|
| **Donor** | Posts surplus food (edit/remove while available), shares a handover code at pickup, follows each donation to delivery |
| **NGO** | Browses and filters food (distance, urgency, diet, best match), reserves it, assigns or waits for a volunteer, tracks pickups. Needs admin verification before reserving |
| **Volunteer** | Sees open tasks, accepts one, verifies the donor's 6-digit code at pickup, confirms drop-off |
| **Admin** | Verifies NGOs, sees all members, all donations, network-wide impact and the audit trail |

Every role gets live notifications (bell icon), impact numbers computed from real deliveries, and the Gemini assistant.

Verified NGOs can also enable phone banner alerts for new donations. Web Push is optional and requires the server's VAPID keys (see below). On iPhone or iPad, add SurplusReach to the Home Screen and launch it from that icon before enabling push notifications.

## Run locally

Prerequisites: Python 3.11+, Node.js 20+, MySQL 8+.

### Backend
```bash
cd backend
python -m venv .venv && source .venv/bin/activate      # Windows: py -m venv .venv ; .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env                                    # set DATABASE_URL and JWT_SECRET (keys are optional, see below)
mysql -u root -p < schema.sql
uvicorn app.main:app --reload
```
On first start an administrator is created automatically: **admin123@surplusreach.com / admin123** (name Admin123). **Change this password before going public** (set `DEFAULT_ADMIN_*` in `backend/.env` before the first start to use different details). API docs: http://localhost:8000/docs. Existing databases are upgraded automatically on startup (new `firebase_uid`, notification and push-subscription schema).

### Frontend
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```
Open http://localhost:5173. **Just looking around? Choose "Open a preview workspace"** on the sign-in page to explore any of the four roles without a backend.

### Tests
```bash
cd backend && pip install pytest && python -m pytest -q   # 11 end-to-end API tests on a throwaway SQLite DB
```

## Administrators
- The seeded admin can add **one more administrator** (two in total) from **Members → Add administrator**. Delete one to add another.
- Admins can **delete any other account** (Members → bin icon). Deleting a donor removes their listings; deleting an NGO releases its reservations back to available; deleting a volunteer reopens their pickups for others. Affected users get a notification. You cannot delete your own account.
- If you use Firebase, deleting here does not remove the person from the Firebase console (delete them there too, or they could register again).

## Time zone
All times are shown in **India Standard Time (IST)** on every device, including the "Use by" field and daily charts. The server stores UTC and the UI converts.

## Adding your API keys

Maps and location search use public OpenStreetMap-based services and need no API key. Firebase and AI providers remain optional. Restart the dev servers after editing `.env`.

### 1. Firebase Authentication
1. [Firebase console](https://console.firebase.google.com) → create a project → **Build → Authentication → Sign-in method**: enable **Email/Password** and **Google**.
2. **Project settings → Your apps → Web app** → copy the config into `frontend/.env`:
   `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`.
3. Put the same project id in `backend/.env` as `FIREBASE_PROJECT_ID` (no service account file is needed; the server verifies ID tokens against Google's public keys).
4. **Authentication → Settings → Authorised domains**: add your Vercel domain when you deploy.

How it works: the browser signs in with Firebase, then exchanges the ID token at `POST /api/auth/firebase` for a SurplusReach session. Roles, NGO verification and permissions stay in your MySQL database. Email must be verified (sign-up sends the link; Google accounts are already verified). Admins created with `create_admin` can still sign in with their password. Password reset uses Firebase emails.

### 2. Phone banner notifications (Web Push)
1. Generate a VAPID key pair from the `backend` folder with `python generate_vapid.py`. Keep the private key secret and do not commit either value.
2. In Render, open the `surplusreach-api` service → **Environment**. Add `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` using the generated values, plus `VAPID_SUBJECT` set to `mailto:your-contact-email@example.com`. Save changes and redeploy the API.
3. A verified NGO opens the HTTPS site on their phone, signs in, taps **Enable phone alerts**, and allows notifications. The server sends new-donation alerts to subscribed devices; the in-app bell remains available too.
4. On iPhone or iPad, first use Safari's **Share → Add to Home Screen**, open SurplusReach from the new Home Screen icon, then enable phone alerts.

The website prompts each NGO for notification permission. A subscription is stored against that NGO account and can be disabled from the same button on that device. VAPID key changes require each device to subscribe again.

### 3. OpenStreetMap maps and location search
The interactive maps use OpenStreetMap tiles through React Leaflet, Photon (Komoot) for address type-ahead, Nominatim for explicit address and reverse-geocoding lookups, and OSRM for road routes and distance estimates. No Google Maps key or Render map environment variable is needed. The map shows donor food listings, the user's location, searched places and road routes, and includes links to OpenStreetMap directions. OpenStreetMap attribution is displayed on the map.

These are public services with fair-use limits and no uptime guarantee. Review the [Nominatim public service usage policy](https://operations.osmfoundation.org/policies/nominatim/): address lookup is user-triggered, throttled and cached; Nominatim does not permit autocomplete. Type-ahead uses Photon instead. Photon and OSRM demo services are for low-volume use; for sustained or commercial traffic, use a hosted provider or operate your own services.

### 4. Gemini assistant
Create a key in [Google AI Studio](https://aistudio.google.com/apikey) and set `GEMINI_API_KEY` in `backend/.env`. The key stays on the server. The default model is `gemini-3.5-flash-lite` (`GEMINI_MODEL`); `gemini-2.5-flash` was retired on 1 Dec 2026, so check the [model list](https://ai.google.dev/gemini-api/docs/models) if you change it. The assistant is role-aware, knows a short snapshot of the user's own activity, keeps history per user and always states that answers are general guidance, not a food-safety certification.

### 5. More free assistants (optional, all free)
The chat window has an **Assistant** picker and automatically falls back to the next one if a service is busy or rate limited. Add any of these to `backend/.env`:

| Assistant | Cost | How to get access |
|---|---|---|
| **Groq** (Llama 3.3) | Free plan, no card | Sign up at console.groq.com → API Keys → `GROQ_API_KEY` |
| **OpenRouter** (free `:free` models) | Free models, small daily limit | openrouter.ai → Keys → `OPENROUTER_API_KEY` (choose any model ending in `:free` for `OPENROUTER_MODEL`) |
| **Ollama** (runs on your computer) | Free, no key, no limits | Install from ollama.com, run `ollama pull llama3.2`, set `OLLAMA_MODEL=llama3.2` (needs a computer that stays on; not for Render) |

Free-tier limits change, so check each provider's page. `AI_PROVIDER=auto` (default) tries Gemini, Groq, OpenRouter, then Ollama.

## Notes

- Tailwind was removed (it was installed but unused); styling lives in `frontend/src/styles.css`.
- Grok was replaced by Gemini.
- Datetimes are now sent to the browser as UTC with a `Z`, which fixes use-by times being shifted by the user's timezone.
- Before a public launch: HTTPS, managed MySQL, secret management, backups, rate limiting (the handover code already locks after 5 wrong tries), monitoring and a review of Firebase settings and public map-service usage limits.
