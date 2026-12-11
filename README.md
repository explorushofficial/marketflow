# MARKETFLOW

Educational event-driven Indian equity-market analysis and no-look-ahead historical paper-trading simulator for students.

> **Disclaimer:** MARKETFLOW is strictly for educational use. It is **not** a live trading terminal, brokerage, or investment advisory service. Historical association does not establish causation, and all simulated P&L is gross (before brokerage, STT, GST, stamp duty, or slippage).

## Architecture
- **Frontend:** React, TypeScript, Vite, Tailwind CSS v4, React Router, Apache ECharts, Lucide React (`frontend/`)
- **Backend:** Python 3.12+, FastAPI, Pydantic v2, Firebase Admin SDK, Pandas, NumPy (`backend/`)
- **Auth & Database:** Firebase Authentication (Email/Password) & Cloud Firestore Spark Plan (`firebase/`)
- **Docs:** [QUOTA.md](docs/QUOTA.md), [METHODOLOGY.md](docs/METHODOLOGY.md), [DATA_MODEL.md](docs/DATA_MODEL.md), [DEPLOYMENT.md](docs/DEPLOYMENT.md), [HANDOVER.md](docs/HANDOVER.md)

## Quick Local Development (Against Firebase Emulators)

### Prerequisites
- Python 3.12+ (tested on 3.14)
- Node.js 20+ & npm
- Java JDK 17+ (for Firebase Firestore Emulator)

### 1. Environment Files
Copy the example env files (never commit real `.env` files):
```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

### 2. Install Dependencies
```powershell
# Backend
python -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt

# Frontend
npm --prefix frontend install

# Firebase Emulator & Rules Testing Tools
npm --prefix firebase install
```

### 3. Run Local Stack (3 Terminals)
**Terminal 1 — Firebase Auth & Firestore Emulators:**
```powershell
.\firebase\node_modules\.bin\firebase.cmd --config firebase\firebase.json --project marketflow-demo emulators:start --only auth,firestore
```
**Terminal 2 — Seed & Backend API:**
```powershell
$env:FIREBASE_AUTH_EMULATOR_HOST="127.0.0.1:9099"
$env:FIRESTORE_EMULATOR_HOST="127.0.0.1:8080"
backend\.venv\Scripts\python.exe backend\scripts\seed_instruments.py
backend\.venv\Scripts\python.exe backend\scripts\create_demo_user.py
backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --reload --port 8000
```
**Terminal 3 — Frontend Vite Dev Server:**
```powershell
npm --prefix frontend run dev
```
Open `http://localhost:5173`.

## Running Automated Tests
```powershell
# Frontend unit tests + build
npm --prefix frontend run test
npm --prefix frontend run build

# Backend + Firestore Rules tests against Emulators
.\firebase\node_modules\.bin\firebase.cmd --config firebase\firebase.json --project marketflow-demo emulators:exec --only auth,firestore "npm --prefix firebase run test:rules && backend\.venv\Scripts\python.exe -m pytest -c backend\pytest.ini backend\tests -v"
```
