# Docker Setup & Portable Deployment Guide

## Architecture

```text
Browser (http://localhost:5173)
   │
   ▼
frontend (Nginx Alpine :80 -> host :5173)
   │  - Serves Vite + React SPA (with React Router fallback)
   │  - Proxies /api/* -> http://backend:8000 (optional relative API calls)
   │
   ▼
backend (Node 22 Alpine :8000 -> host :8000)
   │  - Express 5 API (/api/auth, /api/user)
   │  - Connects via least-privilege app user to mongo:27017/interviewer_rk
   │
   ▼
mongo (MongoDB 7 :27017 -> 127.0.0.1:27017)
   │
   ▼
Named Volume: mongo_data (/data/db)
```

---

## Key Concepts

| Concept | What It Is | Stored In Git / Docker Hub? |
|---|---|---|
| **Docker Image** | Built snapshot of app code + Node/Nginx dependencies | Built from `Dockerfile` (no DB data inside) |
| **Docker Container** | Running instance of an image | Ephemeral (recreated on `up --build`) |
| **Docker Volume (`mongo_data`)** | Persistent disk storage managed by Docker | Local machine only (survives `down` & rebuilds) |
| **Database Archive (`.archive.gz`)** | Portable compressed backup of MongoDB data | Saved in `backups/` (transfer securely yourself) |

---

## Environment Files

1. **Root `.env`** (copy from `.env.example`):
   - `MONGO_ROOT_USER`, `MONGO_ROOT_PASSWORD`, `MONGO_APP_USER`, `MONGO_APP_PASSWORD`, `MONGO_DB_NAME=interviewer_rk`
   - `BACKEND_PORT=8000`, `FRONTEND_PORT=5173`, `CORS_ORIGIN=http://localhost:5173`
   - `VITE_FIREBASE_API_KEY`, `VITE_RAZORPAY_KEY_ID`, `VITE_SERVER_URL=http://localhost:8000`
2. **Backend `backend/.env`** (copy from `backend/.env.example`):
   - `JWT_SECRET`, `OPENROUTER_API`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`
   - Note: `docker-compose.yml` overrides `MONGO_URL`, `PORT`, `NODE_ENV`, and `CORS_ORIGIN` for the container network automatically.

---

## Daily Docker Lifecycle Commands

1. **Start / Build the full stack:**
   ```powershell
   docker compose up -d --build
   ```
2. **Stop containers (keeps containers and data):**
   ```powershell
   docker compose stop
   ```
3. **Restart containers:**
   ```powershell
   docker compose restart
   ```
4. **Rebuild images and recreate containers (preserves `mongo_data` volume):**
   ```powershell
   docker compose up -d --build
   ```
5. **Remove containers and network WITHOUT deleting database data:**
   ```powershell
   docker compose down
   ```
6. **Inspect MongoDB data:**
   ```powershell
   docker exec -it ai-interview-mongo mongosh -u "<MONGO_ROOT_USER>" -p "<MONGO_ROOT_PASSWORD>" --authenticationDatabase admin
   ```
7. **Back up local Docker MongoDB:**
   ```powershell
   .\scripts\backup-local-mongo.ps1
   ```
8. **Restore local Docker MongoDB from a backup archive:**
   ```powershell
   .\scripts\restore-local-mongo.ps1
   ```
9. **Optional Mongo Express UI (debugging only):**
   ```powershell
   docker compose --profile debug up -d
   # Open http://localhost:8081
   ```
10. **Intentionally delete the database volume (DESTRUCTIVE — erases all local DB data):**
    ```powershell
    docker compose down -v
    ```
    > **Warning:** Never run `docker compose down -v` unless you intend to wipe the entire local MongoDB database.

---

## Running on a New Laptop

1. **Install prerequisites:** Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and Git.
2. **Clone the repository:**
   ```powershell
   git clone <your-repo-url>
   cd "ai interview"
   ```
3. **Create environment files:**
   ```powershell
   Copy-Item .env.example .env
   Copy-Item backend\.env.example backend\.env
   ```
   Fill in your secrets in `.env` and `backend/.env`.
4. **Copy your database archive securely:** Place `atlas-backup.archive.gz` (or your latest `local-backup-*.archive.gz`) into `backups\`.
5. **Start MongoDB and wait for healthy status:**
   ```powershell
   docker compose up -d mongo
   docker compose ps
   ```
6. **Restore the database:**
   ```powershell
   .\scripts\restore-local-mongo.ps1
   ```
7. **Start the complete application:**
   ```powershell
   docker compose up -d --build
   ```
8. **Verify in browser & logs:**
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:8000`
   - Logs: `docker compose logs -f`
