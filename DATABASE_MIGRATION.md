# MongoDB Atlas to Local Docker Migration Guide

This guide explains how to safely back up your existing MongoDB Atlas database (`interviewer_rk`) and restore it into the local Docker `mongo` container without modifying or endangering your production Atlas cluster.

---

## Safety Rules

1. **Read-only on Atlas:** `mongodump` only reads data; never run `mongorestore` or `drop` commands against your Atlas URI.
2. **No `--drop` by default:** `scripts/restore-local-mongo.ps1` checks whether the local `interviewer_rk` database already has collections and refuses to overwrite without confirmation.
3. **Never commit secrets or backups:** `.env`, `backend/.env`, `frontend/vite-project/.env`, and `backups/` are all ignored by `.gitignore`.

---

## Step 1: Configure Local Environment Variables

1. Copy the root template to `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Fill in strong passwords for `MONGO_ROOT_USER`, `MONGO_ROOT_PASSWORD`, `MONGO_APP_USER`, and `MONGO_APP_PASSWORD` in `.env`.
3. Set `ATLAS_URI` in `.env` (or export `$env:ATLAS_URI` in your terminal). If `ATLAS_URI` is omitted, `scripts/backup-atlas.ps1` automatically checks `backend/.env` for an Atlas `MONGO_URL`.
4. Ensure `backend/.env` has `JWT_SECRET` (and any optional keys like `OPENROUTER_API`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`).

---

## Step 2: Back Up MongoDB Atlas

Run the Windows PowerShell backup script (uses native `mongodump` if installed, or automatically falls back to a `mongo:7` Docker container):

```powershell
.\scripts\backup-atlas.ps1
```

Cross-platform (macOS / Linux / Git Bash):

```bash
bash ./scripts/backup-atlas.sh
```

Output archive:
- `backups/atlas-backup.archive.gz`

The script verifies the archive exists and is non-empty, and never prints your Atlas URI or password.

---

## Step 3: Start Local Docker MongoDB

Start only the `mongo` service first and wait until its health check passes:

```powershell
docker compose up -d mongo
docker compose ps
```

On first initialization (when `mongo_data` is empty), [mongo/init-mongo.js](file:///c:/Users/USER/OneDrive/Desktop/ai%20interview/mongo/init-mongo.js) creates the least-privilege `readWrite` application user on `interviewer_rk`.

---

## Step 4: Restore Into Local Docker MongoDB

Run the safe restore script:

```powershell
.\scripts\restore-local-mongo.ps1
```

What it does:
1. Confirms `ai-interview-mongo` is running.
2. Checks if `interviewer_rk` already has collections (prompts before proceeding if non-empty).
3. Restores `backups/atlas-backup.archive.gz` using `mongorestore` with `--nsInclude="interviewer_rk.*"`.
4. Prints collection names, document counts, and index counts.

---

## Step 5: Verify Restored Data

Inspect the database manually inside the container:

```powershell
docker exec -it ai-interview-mongo mongosh -u "<MONGO_ROOT_USER>" -p "<MONGO_ROOT_PASSWORD>" --authenticationDatabase admin
```

Inside `mongosh`:

```javascript
use interviewer_rk
show collections
db.users.countDocuments()
db.interviews.countDocuments()
db.payments.countDocuments()
db.users.getIndexes()
db.users.findOne()
```

---

## Step 6: Start the Full Application

```powershell
docker compose up -d --build
```

The backend connects to `mongodb://<MONGO_APP_USER>:<MONGO_APP_PASSWORD>@mongo:27017/interviewer_rk?authSource=interviewer_rk` — completely independent of MongoDB Atlas.

---

## Local Snapshot Backups (Day-to-Day)

To back up your local Docker MongoDB at any time:

```powershell
.\scripts\backup-local-mongo.ps1
```

This creates a timestamped archive in `backups/local-backup-YYYYMMDD-HHmmss.archive.gz` that you can copy to another laptop and restore with:

```powershell
.\scripts\restore-local-mongo.ps1 -ArchivePath .\backups\local-backup-YYYYMMDD-HHmmss.archive.gz
```
