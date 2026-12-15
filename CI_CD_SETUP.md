# CI/CD Pipeline Setup Guide

Production-grade GitHub Actions CI/CD pipeline for the **AI Interview** MERN monorepo, preserving existing **Vercel** (frontend), **Railway** (backend), **MongoDB**, and **Docker / Docker Compose** architecture.

---

## 1. How the Pipeline Works

```text
Pull Request -> main  OR  Push -> feature/** / feat/** / fix/**
  ├─ Frontend CI (oxlint + vite build)
  ├─ Backend CI (npm ci + node --check + startup smoke test with mongo:7)
  └─ Docker CI (docker compose config + build frontend & backend images)
  (No GHCR push, no production deploy)

Push -> main
  ├─ Reusable CI Gate: Frontend CI + Backend CI + Docker CI
  │    └─ If ANY check fails -> Pipeline stops (No GHCR push, No deploy)
  ├─ Build & Push Docker Images to GHCR (tagged with <commit-sha> & latest)
  ├─ Deploy Backend -> Railway (when RAILWAY_TOKEN is configured)
  └─ Deploy Frontend -> Vercel (native GitHub integration or VERCEL_TOKEN)
```

---

## 2. GitHub Actions Workflows

| Workflow | File | Triggers | What It Does |
|---|---|---|---|
| **Frontend CI** | `.github/workflows/ci-frontend.yml` | PR to `main`, non-`main` pushes (`frontend/**`), `workflow_call` | Node 22 + npm cache, `npm ci`, `npm run lint` (`oxlint`), `npm run build` (`vite build`) |
| **Backend CI** | `.github/workflows/ci-backend.yml` | PR to `main`, non-`main` pushes (`backend/**`), `workflow_call` | Starts temporary `mongo:7` service, `npm ci`, `node --check` on `server.js` & modules, startup smoke test on `/api/user/currentUser` |
| **Docker CI** | `.github/workflows/ci-docker.yml` | PR to `main`, non-`main` pushes (`frontend/**`, `backend/**`, `mongo/**`, `docker-compose.yml`), `workflow_call` | Validates `docker compose config --quiet` and builds both Dockerfiles with Buildx GHA layer caching |
| **CD - GHCR & Deploy** | `.github/workflows/cd-deploy.yml` | `push` to `main`, `workflow_dispatch` | Gates on all 3 CI workflows, pushes images to `ghcr.io`, triggers Railway/Vercel deploy |

---

## 3. Required GitHub Secrets & Variables

Configure these in **GitHub Repository → Settings → Secrets and variables → Actions**:

### Secrets
| Name | Required? | Used By | Purpose |
|---|---|---|---|
| `GITHUB_TOKEN` | Automatic | `cd-deploy.yml` | Built-in token with `packages: write` to push to GHCR |
| `VITE_FIREBASE_API_KEY` | Recommended | `ci-frontend.yml`, `cd-deploy.yml` | Firebase client key baked into Vite build |
| `VITE_RAZORPAY_KEY_ID` | Optional | `ci-frontend.yml`, `cd-deploy.yml` | Razorpay public key for Vite build |
| `RAILWAY_TOKEN` | Required for CI->Railway CD | `cd-deploy.yml` | Railway project token for `railway up` |
| `VERCEL_TOKEN` | Optional | `cd-deploy.yml` | Only needed if deploying via CLI instead of Vercel's GitHub app |
| `VERCEL_ORG_ID` | Optional | `cd-deploy.yml` | Vercel team/org ID (required only if `VERCEL_TOKEN` is set) |
| `VERCEL_PROJECT_ID` | Optional | `cd-deploy.yml` | Vercel project ID (required only if `VERCEL_TOKEN` is set) |

### Repository Variables (`Variables` tab)
| Name | Default | Purpose |
|---|---|---|
| `VITE_SERVER_URL` | `http://localhost:8000` | Production backend URL (e.g., your Railway HTTPS URL) for Vite builds |
| `RAILWAY_SERVICE` | `backend` | Exact service name in your Railway project |

> **Security:** Never hardcode secrets in workflow YAML files, and never print `$RAILWAY_TOKEN`, `$VERCEL_TOKEN`, or API keys in `run:` steps.

---

## 4. Configuring GitHub Container Registry (GHCR)

1. `cd-deploy.yml` logs into `ghcr.io` using `secrets.GITHUB_TOKEN` with `permissions: packages: write` (no PAT needed).
2. After the first `main` push succeeds, two packages appear under your GitHub profile/org **Packages** tab:
   - `ghcr.io/<your-github-username>/ai-interview-backend:<commit-sha>` (and `:latest`)
   - `ghcr.io/<your-github-username>/ai-interview-frontend:<commit-sha>` (and `:latest`)
3. **Repository setting check:** Go to **Repo Settings → Actions → General → Workflow permissions** and ensure **Read and write permissions** is enabled (or `packages: write` in the workflow is allowed).

---

## 5. Configuring Railway & Vercel

### Railway (Backend)
1. Open your Railway project → **Project Settings → Tokens** → create a **Project Token**.
2. Add it as `RAILWAY_TOKEN` in GitHub **Actions Secrets**.
3. Add `RAILWAY_SERVICE` in GitHub **Actions Variables** matching your backend service name in Railway.
4. Keep your production environment variables (`MONGO_URL`, `JWT_SECRET`, `CORS_ORIGIN`, `OPENROUTER_API`, `RAZORPAY_*`) inside Railway's dashboard — the workflow never overwrites them.

### Vercel (Frontend)
- **Recommended:** Keep Vercel's native GitHub integration connected to `main` (root directory `frontend/vite-project`), and leave `VERCEL_TOKEN` unset so `cd-deploy.yml` skips CLI deployment and avoids duplicate deploys.
- **Alternative (CI-gated Vercel deploy):** Disable auto-deploy in Vercel Git Settings and add `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID` to GitHub Secrets.

---

## 6. Troubleshooting Failed Builds

- **Frontend lint/build fails:** Run `cd frontend/vite-project && npm ci && npm run lint && npm run build` locally to reproduce.
- **Backend smoke test fails:** Check `docker logs` or run `cd backend && node --check server.js`. Ensure `server.js` listens on `PORT` and doesn't crash if optional env vars are unset in `NODE_ENV=test`.
- **Docker CI fails on `docker compose config`:** Verify `docker-compose.yml` syntax with `docker compose --env-file .env.example config --quiet`.
- **GHCR push returns `403 permission denied`:** Enable **Workflow permissions → Read and write** in GitHub repo settings, or check package ownership if the repo was transferred.
- **Railway deploy fails:** Verify `RAILWAY_TOKEN` is a **Project Token** (not expired) and `RAILWAY_SERVICE` matches the service name in Railway.

---

## 7. Rolling Back a Deployment

- **Frontend (Vercel):** Open **Vercel Dashboard → Project → Deployments**, select the previous healthy deployment, and click **Promote to Production** (instant rollback).
- **Backend (Railway):** Open **Railway Dashboard → Service → Deployments**, select the last working deployment, and click **Redeploy** / **Rollback**.
- **Docker / GHCR:** Every push tags images with the immutable commit SHA (`ghcr.io/<owner>/ai-interview-backend:<previous-sha>`). Pull or redeploy that exact SHA tag instead of `:latest`.
- **Git:** Revert the bad commit on `main` (`git revert <bad-sha> && git push origin main`) so CI runs and deploys the reverted state cleanly.
