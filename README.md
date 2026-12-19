# Hariat Navigation Platform

## Prerequisites

- Node.js and npm
- Docker Desktop
- PostgreSQL can be started through Docker Compose

## Setup

1. Copy `.env.example` to `.env` and fill in provider keys when available.
2. Install dependencies:

   ```bash
   npm install
   npm run install:all
   ```

3. Start PostgreSQL:

   ```bash
   docker compose up -d postgres
   ```

4. Start the app:

   ```bash
   npm run dev
   ```

- Client: `http://localhost:5173`
- API health: `http://localhost:3001/health`

## Project Layout

- `client/`: React/Vite interface
- `server/src/ai/`: model orchestration and prompt/tool code
- `server/src/maps/`: provider adapters
- `server/src/planning/`: deterministic planning and constraint logic
- `server/src/db/`: database schema and queries
- `evals/`: evaluation cases and runner
- `docs/`: architecture, decisions, and security/privacy notes

The initial scaffold is conventional setup. Core orchestrator, planning, validation,
and provider implementations are intentionally left for guided implementation.
