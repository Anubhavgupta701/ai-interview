# Interviewer – AI Mock Interview Platform That Actually Judges You.



<p align="center">
  <a href="https://your-live-link.com"><img src="https://img.shields.io/badge/🚀%20Live%20Demo-Visit%20Now-00C853?style=for-the-badge" /></a>
  <a href="https://github.com/your-username/interviewer"><img src="https://img.shields.io/github/stars/your-username/interviewer?style=for-the-badge&color=yellow" /></a>
  <a href="https://your-live-link.com"><img src="https://img.shields.io/badge/Status-Production%20Ready-success?style=for-the-badge" /></a>
</p>

<p align="center">
  <b>An end-to-end AI SaaS that converts your Resume into a real interview, evaluates your voice & content, and gives you a downloadable performance report.</b>
</p>

---

## 📌 Table of Contents
- [Why I Built This](#-why-i-built-this)
- [Live Demo & Screenshots](#-live-demo--screenshots)
- [System Architecture](#-system-architecture)
- [Key Features](#-key-features)
- [Tech Stack - Deep Dive](#-tech-stack---deep-dive)
- [Project Structure](#-project-structure)
- [Getting Started](#-getting-started)
- [Environment Variables](#-environment-variables)
- [Roadmap](#-roadmap)
- [Author](#-author)

### 🎯 Why I Built This
LeetCode does not teach you how to *speak*. YouTube mocks don't give you data.

I failed to quantify my own interview performance, so I built a system that measures what actually matters:
**Confidence, Correctness, Communication Clarity.**

### 🔥 Live Demo & Screenshots

**Live URL:** https://rk-interviewer.onrender.com

| Feature | Preview |
| :--- | :--- |
| **AI Resume Analysis** | ![resume](https://via.placeholder.com/400x200?text=Resume+Analysis+SS) |
| **Voice Interview UI** | ![interview](https://via.placeholder.com/400x200?text=Interview+UI+SS) |
| **Final Report PDF** | ![report](https://via.placeholder.com/400x200?text=Final+Report+SS) |

### 🏗️ System Architecture

This is not a simple API wrapper. This is a complete pipeline.

```mermaid
graph TD
    A[User: Role / Resume Upload] --> B{AI Parser Service}
    B -->|Extracts Skills, Projects, JD| C[Prompt Engine]
    C --> D[LLM - GPT-4o / Gemini - Generates 5 Qs]
    D --> E[Interview Engine - Voice/Text]
    E --> F[STT - Whisper / Web Speech API]
    F --> G[Evaluation Engine]
    G -->|Scores Confidence, Correctness, Filler Words| H[Report Generator]
    H --> I[PDF Report + Dashboard]
    E --> J[Razorpay Credit Logic]
```

---

## 🐳 Docker Setup

Run the frontend, backend, and local MongoDB (`interviewer_rk`) using Docker Compose.

## Services & Ports

| Service | Image / Build | Port | Purpose |
|---|---|---|---|
| `frontend` | `./frontend/vite-project/Dockerfile` (`nginx:alpine`) | `5173` → `80` | Vite React SPA + `/api/` reverse proxy |
| `backend` | `./backend/Dockerfile` (`node:22-alpine`) | `8000` → `8000` | Express API (`node server.js`) |
| `mongo` | `mongo:7` | `127.0.0.1:27017` | Local MongoDB with `mongo_data` volume |
| `mongo-express` *(optional)* | `mongo-express:1.0.2-20` | `127.0.0.1:8081` | DB UI (`--profile debug`) |

## Quick Start

1. **Create `.env` files:**
   ```powershell
   Copy-Item .env.example .env
   Copy-Item backend\.env.example backend\.env
   ```
   Fill in your credentials in `.env` and `backend\.env`.

2. **Start MongoDB & restore backup (if migrating from Atlas):**
   ```powershell
   .\scripts\backup-atlas.ps1
   docker compose up -d mongo
   .\scripts\restore-local-mongo.ps1
   ```

3. **Build & start all containers:**
   ```powershell
   docker compose up -d --build
   ```

4. **Verify:**
   - Frontend: `http://localhost:5173`
   - Backend: `http://localhost:8000`
   - Status: `docker compose ps`

## Docker Commands

```powershell
docker compose up -d --build   # Build images and start containers
docker compose stop            # Stop containers (keeps data)
docker compose restart         # Restart containers
docker compose down            # Remove containers/network (keeps mongo_data volume)
docker compose logs -f         # Stream container logs
docker compose --profile debug up -d  # Start with Mongo Express (http://localhost:8081)
```

> **Warning:** `docker compose down -v` deletes the `mongo_data` volume and erases the local database.

---

## ⚙️ CI/CD Pipeline

Automated with GitHub Actions (see [CI_CD_SETUP.md](./CI_CD_SETUP.md) for full details):

- **Frontend CI** (`.github/workflows/ci-frontend.yml`): `npm ci`, `npm run lint` (`oxlint`), `npm run build`
- **Backend CI** (`.github/workflows/ci-backend.yml`): `npm ci`, `node --check`, startup smoke test against `mongo:7`
- **Docker CI** (`.github/workflows/ci-docker.yml`): `docker compose config --quiet` + Buildx builds
- **CD & GHCR** (`.github/workflows/cd-deploy.yml`): On `push` to `main`, gates on all 3 CI workflows, pushes images to `ghcr.io`, and deploys to Railway / Vercel.
