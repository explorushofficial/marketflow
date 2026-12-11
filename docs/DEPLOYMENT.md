# MARKETFLOW Free-Tier Deployment Guide

All components run at **zero cost** without attaching a billing account. Verify current limits on official provider pricing pages before provisioning.

## 1. Firebase Project Setup (Spark Plan)
1. Create a new project in the [Firebase Console](https://console.firebase.google.com) on the **Spark (free) plan** (do not upgrade to Blaze).
2. Enable **Authentication -> Sign-in method -> Email/Password** (leave Phone/SAML disabled).
3. Create **Cloud Firestore** in production mode; select a region close to India (e.g. **`asia-south1` (Mumbai)** if available).
4. Deploy security rules and composite indexes from `firebase/`:
   ```bash
   cd firebase
   npx firebase login
   npx firebase use <YOUR_FIREBASE_PROJECT_ID>
   npx firebase deploy --only firestore:rules,firestore:indexes
   ```
5. Register a **Web App** in Project Settings -> copy the public `apiKey`, `authDomain`, `projectId`, `appId` (these are safe for frontend `VITE_*` env vars).
6. Generate **one Service Account JSON** (Project Settings -> Service Accounts -> Generate new private key). **NEVER commit this JSON file to Git.** Store its minified JSON string ONLY as a secret environment variable (`FIREBASE_SERVICE_ACCOUNT_JSON`) on your backend host.

## 2. Backend Deployment (Render Free Web Service)
1. Create a free **Web Service** on Render connected to your repository with Root Directory `backend/` (using `backend/Dockerfile` or native Python 3.12+ with `uvicorn app.main:app --host 0.0.0.0 --port $PORT`).
2. Set environment variables on Render:
   - `APP_ENV=production`
   - `LOG_LEVEL=INFO`
   - `FIREBASE_PROJECT_ID=<YOUR_FIREBASE_PROJECT_ID>`
   - `FIREBASE_SERVICE_ACCOUNT_JSON=<minified single-line JSON from step 1.6>`
   - `CORS_ORIGINS=https://<YOUR_FRONTEND_DOMAIN>` (comma-separated, never `*`)
   - `RATE_LIMIT_WRITE_PER_MINUTE=30`
   - `RATE_LIMIT_REPLAY_ADVANCE_PER_MINUTE=120`
3. Verify `GET https://<your-render-url>/health` returns HTTP `200`.

### Uptime Pinger Setup (Cold-Start Mitigation)
Render free services spin down after 15 minutes of inactivity (~30–60s cold start).
- Create a free monitor on **UptimeRobot** (5-minute HTTP(S) check) targeting `https://<your-render-url>/health`.
- The frontend also handles cold starts automatically with a `"Waking up server..."` banner, 65s timeout, and up to 3 exponential retries.

## 3. Frontend Deployment (Firebase Hosting or Cloudflare Pages)
1. Set build-time environment variables (`frontend/.env.production`, untracked, or Cloudflare Pages / GitHub Action env):
   - `VITE_API_BASE_URL=https://<your-render-url>`
   - `VITE_FIREBASE_API_KEY=...`
   - `VITE_FIREBASE_AUTH_DOMAIN=...`
   - `VITE_FIREBASE_PROJECT_ID=...`
   - `VITE_FIREBASE_APP_ID=...`
   - `VITE_USE_FIREBASE_EMULATORS=false`
2. Build and deploy:
   - **Firebase Hosting:**
     ```bash
     cd frontend && npm run build
     cd ../firebase && npx firebase deploy --only hosting
     ```
   - **Cloudflare Pages:** Set root directory `frontend`, build command `npm run build`, output directory `dist`.
3. Add your deployed frontend domain(s) to **Firebase Console -> Authentication -> Settings -> Authorized domains**.

## 4. Initial Seed & Admin Setup
Run locally with `FIREBASE_SERVICE_ACCOUNT_JSON` or `GOOGLE_APPLICATION_CREDENTIALS` pointing to your service account (do not set emulator env vars when targeting production):
```bash
cd backend
python scripts/seed_instruments.py
python scripts/create_demo_user.py
python scripts/seed_events_template.py
```

## 5. Rollback Note
- **Frontend:** In Firebase Hosting or Cloudflare Pages, select the previous release in the dashboard and click **Rollback** (instant static rollback).
- **Backend:** In Render, redeploy the previous commit from the **Events / Deploys** tab.
- **Rules/Indexes:** Revert `firebase/firestore.rules` or `firebase/firestore.indexes.json` in Git and re-run `firebase deploy --only firestore:rules,firestore:indexes`.

## 6. What Breaks If You Exceed Free Quotas
- **Firestore Spark (50K reads / 20K writes / 1 GiB/day):** Because no billing account is attached, Firebase hard-blocks further Firestore operations with `429 RESOURCE_EXHAUSTED` until the daily UTC midnight reset—you will **never** be charged money.
- **Firebase Hosting Transfer Cap:** Static site serves a temporary quota-exceeded page until the daily/monthly transfer resets; moving to Cloudflare Pages avoids strict static bandwidth caps.
- **Render Free Instance Hours / Cold Starts:** Exceeding the 750 free instance-hours/month suspends the web service until the next billing cycle starts. Keep only 1 backend service per account.
