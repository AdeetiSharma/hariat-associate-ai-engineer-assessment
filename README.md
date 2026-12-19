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

## AI tools used and my role

**Tools:** Claude Code (VS Code) for scaffolding, boilerplate and code
generation; Claude (chat) for learning concepts, design review and interview
preparation. Gemini is the runtime model inside the app.

**What I designed:** the overall architecture, the "AI suggests, code decides"
principle, tool allow-list, constraint rules (must vs prefer), fallback
behaviour, and the evaluation cases.

**How I worked:** Claude Code generated code from my design; I reviewed every
change, asked for explanations of anything unclear, and made my own
modifications. Decisions and alternatives are recorded in
[docs/DECISIONS.md](docs/DECISIONS.md).

**What I verified:** ran build, lint and tests after each step; tested the
location, fallback and outage paths by hand.

**Where AI got it wrong:** AI-generated maps-adapter code used the outdated
`api.openrouteservice.org` host. The provider migration was identified from
HTTP 410 responses, and the adapter was updated to the current HeiGIT host and
Authorization-header authentication.
