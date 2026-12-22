# Hariat Navigation Platform

An end-to-end navigation assessment prototype that combines natural-language
trip requests, Gemini orchestration, maps adapters, route display, deadline
feasibility checks, live/off-route UI behavior, and PostgreSQL trip history.

## Problem and solution

Users need to describe trips naturally while navigation applications need
validated places, routes, and deterministic calculations. This project sends
planning requests to a server-side Gemini adapter, constrains model proposals
to registered tools, executes maps operations behind a provider adapter, and
returns structured destination/route data to the React UI.

The application is a prototype, not a production navigation service. Mock
provider data and unsupported multi-stop behavior are identified explicitly.

## Actual features

- React/Vite/Leaflet UI with OpenStreetMap tiles.
- Browser geolocation permission, acquired-location display, and fallback
  messaging.
- Live geolocation watch and off-route comparison against the displayed route.
- Simulated movement controls for demonstrations.
- Gemini-backed `/api/plan` orchestration with server-side tool allow-listing
  and Zod validation.
- Mock fixture geocoding and route replay plus a HeiGIT/ORS adapter.
- Mock nearby-place search.
- Deadline feasibility for single route calculations:
  route time + known stop durations + 5-minute buffer.
- Feasibility unavailable/multi-stop limitation messages: current requests with
  intermediate stops are not presented as definitive multi-stop routing.
- Manual address fallback when AI planning fails or exceeds the UI wait limit.
- PostgreSQL-confirmed trip history and delete.
- Idempotent Confirm requests using an `Idempotency-Key`.
- Basic prompt-injection resistance demonstration and `/api/plan` rate limiting.

## Assessment deliverables and scenarios

Implemented features currently in the repository include:

- natural-language request entry and clarification;
- Gemini/allow-listed tool orchestration;
- geocoding, maps route display, ETA/distance, and multi-stop input surfaces;
- browser location and live/off-route handling;
- PostgreSQL trip Confirm/history/delete;
- mock and live maps-adapter paths;
- deterministic deadline checks and limited constraint UI;
- prompt-injection demonstration and evaluation suite.

Current acceptance coverage:

- **Ambiguous request:** the app can ask for clarification for ambiguous place
  terms rather than guessing.
- **Constraint conflict:** the deadline/constraint UI can show infeasible,
  spare, and unavailable results. Requests with intermediate stops are
  explicitly marked multi-stop feasibility unavailable.
- **Untrusted place content:** the prompt-injection demo/test is designed to
  keep malicious place text as untrusted data and prevent extra tool actions.
- **Provider/model outage:** a manual address fallback is shown when planning
  fails or the frontend wait is reached.

## AI tools and my role

**Tools:** Copilot was used for scaffolding, boilerplate, code generation,
code review, learning concepts, design review, and interview preparation.
Gemini is the runtime model inside the application, not an AI coding tool for
this repository.

**What I designed:** I designed the application architecture and user flow,
chose the Gemini/tool allow-list approach, maps/provider adapters,
PostgreSQL trip flow, mock fixtures, constraint/assessment trade-offs,
and privacy choices. I reviewed AI-assisted code, asked for explanations,
requested corrections, and made the project decisions.

**What I verified:** I ran and/or reviewed the repository's Vitest server
tests, client build/lint, non-live evaluation runs, and selected manual
provider smoke checks. I have not verified every live provider/model path.

**Where AI got it wrong:**

- **Outdated ORS address:** AI-generated maps code used the retired
  `api.openrouteservice.org` host and received HTTP 410. I traced this to the
  provider migration and updated the adapter to the HeiGIT API paths and
  Authorization-header authentication.
- **Invented coordinates:** AI-generated planning text could include
  unsupported coordinates. I added server-side tool-evidence/final-plan
  validation so a successful irrelevant tool call cannot unlock an unsupported
  plan and unsupported destination evidence is rejected.
- **Wrong route response shape:** AI/provider integration code initially
  expected the wrong directions response shape for the `/geojson` endpoint.
  I updated it to parse `FeatureCollection.features[0].properties.summary` and
  `geometry`, with a focused adapter test.

Decisions and trade-offs are recorded in [docs/DECISIONS.md](docs/DECISIONS.md).

## Technology stack

- Frontend: React 19, Vite, React-Leaflet, Leaflet.
- Backend: Node.js, Express 5.
- Database: PostgreSQL 16 through Docker Compose.
- AI: official `@google/genai` SDK and Gemini.
- Validation: Zod.
- Tests: Vitest.
- Maps: mock/fixture adapter and HeiGIT/ORS adapter.

## Node.js requirements

Use Node.js 22 or newer. The official Google Gen AI SDK used by the server
lists Node.js 22+ as a prerequisite. npm is included with Node.js.

## Installation

1. Install Docker Desktop and Node.js 22+.
2. From the repository root:

   ```bash
   npm run install:all
   ```

3. Create `server/.env` from the root template:

   ```bash
   copy .env.example server\.env
   ```

   PowerShell or another shell can use the equivalent copy command. Fill only
   the runtime values needed for the selected provider.

4. Start PostgreSQL:

   ```bash
   docker compose up -d postgres
   ```

The Docker initialization mounts `server/src/db/schema.sql`. For an existing
database volume, apply schema changes/migrations manually if initialization
SQL was not run on initial volume creation.

## Environment variables

Runtime variables for `server/.env`:

- `PORT`: Express port; default in code is 3001.
- `DATABASE_URL`: PostgreSQL connection string.
- `GEMINI_API_KEY`: Gemini API key. Required for live `/api/plan` model calls.
- `GEMINI_MODEL`: default in code is `gemini-3.1-flash-lite`.
- `ORS_API_KEY`: HeiGIT/ORS key for the live maps adapter.
- `ORS_API_BASE_URL`: shared HeiGIT API root; default
  `https://api.heigit.org`.
- `MAPS_PROVIDER`: `mock` or `ors`. Mock is the default and uses configured
  Avalon fixtures and clearly labelled simulated results. `ors` selects the
  live HeiGIT/ORS implementation.

The repository should contain placeholders, not usable secrets. `server/.env`
is ignored. Provider keys must not be committed.

## Running the application

Start backend and frontend:

```bash
npm run dev
```

- Frontend: http://localhost:5173
- Backend: http://localhost:3001
- Health: http://localhost:3001/health
- Database health: http://localhost:3001/health/database

Run tests and lint/build:

```bash
npm test
npm run eval
npm run build --prefix client
npm run lint --prefix client
```

`npm run eval -- --live` includes live Gemini cases for clear/ambiguous
requests only when explicitly requested; routine results in this repository
are fake-model/fixture evaluations and must not be read as live-model evidence.

## Example scenarios

- “Take me to Avalon Mall”
- “Take me to the mall” (should request clarification)
- “Visit gas, pharmacy and coffee, and arrive at Avalon Mall in 20 minutes”
  (constraint extraction and feasibility UI; multi-stop routing remains
  explicitly limited)
- Provider/model outage (manual address fallback should be available)

## AI orchestration

The constraint-extraction model call and the trip-orchestration model call are
independent and are started together. The orchestrator proposes structured
tool calls. The server checks the allow-list, validates arguments/results with
Zod, executes through the selected maps adapter, validates tool output, and
feeds tool results back to the model. The complete planning request has a
10-second server deadline; the current frontend wait limit is 12 seconds.

## Known limitations

- No authentication or trip ownership is implemented.
- CORS is not restricted to a specific production origin.
- `/api/plan` has IP rate limiting; other APIs do not have equivalent
  documented rate-limit policy.
- Mock geocoding succeeds only for configured fixtures; unknown mock places
  return NOT_FOUND.
- Nearby-place mock results are simulated.
- Intermediate stops are not resolved or routed as separate legs. The API
  calculates deterministic lower-bound estimates using the direct
  origin-to-destination route duration plus stop durations and one 5-minute
  buffer. It can report mandatory-stop definitively infeasible, requested
  itinerary exceeds lower bound, or feasibility unconfirmed; it does not
  claim accurate multi-leg routing or confirmed feasibility.
- The current route adapter supports the implemented single origin/destination
  route flow. It is not a multi-leg router.
- Live Gemini and live provider behavior are not established by fake-model
  evaluations.
- Browser end-to-end tests are not implemented; the current UI coverage is
  build/lint validation plus API/server and scripted harness tests.
- Trace logging for end-to-end prompt/tool/API inspection is not implemented.
- The prompt-injection demo is limited; it is not comprehensive or
  production-grade security.
- Confirmed trip persistence intentionally omits precise origin and route
  geometry.
