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
provider data and lower-bound fallback estimates are identified explicitly.

## Actual features

- React/Vite/Leaflet UI with OpenStreetMap tiles.
- Clarification questions with clickable places. Choosing one plans the trip and keeps
  the requested stops and deadline.
- Browser geolocation permission, acquired-location display, and fallback
  messaging.
- Live geolocation watch and off-route comparison against the displayed route.
- Simulated movement controls for demonstrations.
- Gemini-backed `/api/plan` orchestration with server-side tool allow-listing
  and Zod validation.
- Mock fixture geocoding and route replay plus a HeiGIT/ORS adapter.
- Nearby-place search for gas, pharmacy and coffee: live through HeiGIT
  OpenPOIService, or simulated in mock mode.
- Multi-stop routing through the requested stops. Trips with 2-3 stops are
  reordered when that saves at least 1 minute, with the reason shown. The user's
  order is kept when the request says "then", "after" or similar.
- Exact drop advice for infeasible trips, such as "Drop pharmacy and coffee to
  arrive with 3 min to spare."
- Deadline feasibility for single route calculations:
  route time + known stop durations + 5-minute buffer.
- Definite multi-stop feasibility when every stop is found and routed, with a
  labelled lower-bound estimate when one is not.
- Address box with suggestions while typing, limited to Canada and ranked around
  St. John's. It opens when AI planning fails, or from "Enter an address instead".
- PostgreSQL-confirmed trip history, including each stop, and delete.
- Idempotent Confirm requests using an `Idempotency-Key`.
- Basic prompt-injection resistance demonstration and `/api/plan` rate limiting.

## Assessment deliverables and scenarios

Implemented features currently in the repository include:

- natural-language request entry and clarification;
- Gemini/allow-listed tool orchestration;
- geocoding, route display with named stop markers, ETA/distance, and multi-stop
  routing with stop ordering;
- browser location and live/off-route handling;
- PostgreSQL trip Confirm/history/delete;
- mock and live maps-adapter paths;
- deterministic deadline checks with exact advice on which stops to drop;
- prompt-injection demonstration and evaluation suite.

Current acceptance coverage:

- **Ambiguous request:** the app can ask for clarification for ambiguous place
  terms rather than guessing.
- **Constraint conflict:** the deadline/constraint UI can show infeasible,
  spare, and unavailable results. Requests with intermediate stops get a
  definite result once routed, or an explained lower-bound estimate.
- **Untrusted place content:** the prompt-injection demo/test is designed to
  keep malicious place text as untrusted data and prevent extra tool actions.
- **Provider/model outage:** a manual address fallback is shown when planning
  fails or the frontend wait is reached.

## AI tools and my role

**Tools:** GitHub Copilot  was used for scaffolding,
boilerplate, code generation review. Claude (chat) was used for
learning concepts, design review, documentation review. Gemini is the runtime model inside the application,
not an AI coding tool for this repository.

**What I designed:** I designed the application architecture and user flow,
chose the Gemini/tool allow-list approach, maps/provider adapters,
PostgreSQL trip flow, mock fixtures, constraint/assessment trade-offs,
and privacy choices. I reviewed AI-assisted code,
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
- Live geocoding returned 'Avalon Street' as the first result for
  'Avalon Mall'. Gemini noticed the mismatch and asked for confirmation instead
  of planning to the wrong place. The fix was deterministic: the ORS adapter now
  requests up to 10 candidates and prefers an exact name match, then a whole-word
  prefix match if it is the only one. Otherwise it returns the candidates, and the user is asked instead of silently
  getting the first result. Destinations over 100 km from the origin also trigger
  a clarification instead of a route, and stop categories (gas, pharmacy, coffee)
  are rejected by code in `geocode_place`. Lesson: the model can flag bad
  evidence, but code must fix it.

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
database volume, the server adds the `stops.source` column itself on first use.
Apply any other schema changes manually if the initialization SQL was not run
when the volume was created.

## Environment variables

Runtime variables for `server/.env`:

- `PORT`: Express port; default in code is 3001.
- `DATABASE_URL`: PostgreSQL connection string.
- `GEMINI_API_KEY`: Gemini API key. Required for live `/api/plan` model calls.
- `GEMINI_MODEL`: default in code is `gemini-3.1-flash-lite`.
- `ORS_API_KEY`: HeiGIT/ORS key for the live maps adapter.
- `ORS_API_BASE_URL`: shared HeiGIT API root; default
  `https://api.heigit.org`.
- `MAPS_FOCUS_LAT` / `MAPS_FOCUS_LON`: live geocoding focus point; defaults
  to St. John's, Newfoundland (47.5615, -52.7126).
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
- “Take me to the mall” (asks which one, with nearby malls to click in live mode)
- “Visit gas, pharmacy and coffee, and arrive at Avalon Mall in 20 minutes”
  (finds each stop, reorders them if that saves at least 1 minute, checks the
  deadline, and suggests what to drop)
- Provider/model outage (manual address fallback should be available)

## REST API

The API has no authentication and assumes a single local/application user.
Clients should not expose it as a public unauthenticated service. Validation
errors generally use `400 {"error":"Invalid request","details":[...]}`.

### `POST /api/plan`

Request:

```json
{"text":"Take me to Avalon Mall","origin":{"latitude":47.5615,"longitude":-52.7126}}
```

Example response:

```json
{
  "type":"plan",
  "promptVersion":{"planner":"planner.v3","extraction":"extract.v3"},
  "plan":{"summary":"Travel to Avalon Mall","steps":["Travel to Avalon Mall"]},
  "constraints":{"deadlineMinutesFromNow":null,"destination":"Avalon Mall","stops":[]},
  "feasibility":null,
  "feasibilityUnavailable":false,
  "unknownStops":[],
  "constraintNote":null,
  "destination":{"name":"Avalon Mall, NL, Canada","coordinates":{"latitude":47.561377,"longitude":-52.754352},"source":"Simulated (Avalon fixture replay)","timestamp":"2026-01-01T12:00:00.000Z"},
  "stops":[],
  "stopsUnresolvedReason":null,
  "stopOrder":null,
  "route":{"distanceMeters":3132.9,"durationSeconds":375.9,"geometry":{"type":"LineString","coordinates":[[-52.7126,47.5615],[-52.754352,47.561377]]},"source":"Simulated (deterministic straight-line estimate)","timestamp":"2026-01-01T12:00:00.000Z"}
}
```

Each entry in `stops` has `type`, `priority`, `name`, `coordinates`, `source` and
`timestamp`, in visiting order. If a stop cannot be resolved, `stops` is empty,
`stopsUnresolvedReason` says why, and `feasibility` is a lower-bound estimate.
`stopOrder` has `reordered`, `savedSeconds` and a readable `reason`. When a routed
trip is infeasible, `feasibility.dropSuggestion` has `drop`, `minutesSpare` and
`message`.

`/api/plan` can return a question instead of a plan. `options` holds up to 5 real
places to choose from, and may be empty:

```json
{"type":"question","question":"I couldn't find an exact match. Did you mean one of these?","options":[{"name":"Memorial University of Newfoundland and Labrador, NL, Canada","latitude":47.573061,"longitude":-52.692134,"providerPlaceId":null,"source":"HeiGIT OpenRouteService"}],"promptVersion":{"planner":"planner.v3","extraction":"extract.v3"}}
```

To plan to an option, send the original `text` and `origin` again with
`"destination":{"name":"...","latitude":0,"longitude":0,"source":"..."}`. That place is
used as is, and the stops and deadline in `text` still apply.

Errors have a readable
`message`: `400` for invalid input, `429` when this server's own rate limit is
reached, `503` when Gemini's quota is reached (with `retryAfterSeconds` for the
per-minute limit), `504` for the planning deadline, and `502` for other failures.

### `POST /api/maps/geocode`

Request: `{"text":"Avalon Mall"}`

Response:

```json
{"source":"Simulated (Avalon fixture replay)","name":"Avalon Mall, NL, Canada","latitude":47.561377,"longitude":-52.754352,"providerPlaceId":"openstreetmap:venue:way/828211725"}
```

Mock misses return `404 {"error":"NOT_FOUND","message":"No place matched this destination."}`.
With the live adapter, the nearest place is used when several share the exact name.
Only the text before the first comma is compared with place names; a local city,
province, or postal code after it is ignored. No exact or single prefix match returns
`409` with an `error` message and up to 5 `candidates`, which the UI shows as buttons.

### `GET /api/maps/autocomplete?text=ava`

Suggests up to 5 places. `text` needs 3 to 200 characters. Response:

```json
{"suggestions":[{"name":"Avalon Mall, NL, Canada","latitude":47.561377,"longitude":-52.754352,"providerPlaceId":"openstreetmap:venue:way/828211725","source":"HeiGIT OpenRouteService"}]}
```

Limited to 100 requests per IP per 10 minutes (`429` after that). Provider failures
return `502`; the UI then shows no suggestions and the address can still be submitted.
Mock mode only suggests Avalon Mall.

### `POST /api/maps/nearby`

Request: `{"latitude":47.56,"longitude":-52.71,"category":"gas","radiusMeters":2000}`

Response:

```json
{"source":"Simulated","places":[{"name":"Simulated gas","latitude":47.565,"longitude":-52.705,"providerPlaceId":"simulated-nearby-gas"}]}
```

Live mode supports `gas`, `pharmacy` and `coffee`, returns up to 5 places, and
caps the radius at 2 km (a HeiGIT limit). Failures return `501`.

### `POST /api/maps/route`

Request:

```json
{"coordinates":[[-52.754352,47.561377],[-52.7126,47.5605]],"profile":"driving-car"}
```

Response:

```json
{"source":"Simulated","distanceMeters":3859.8,"durationSeconds":384.7,"geometry":{"type":"LineString","coordinates":[[-52.754352,47.561377],[-52.7126,47.5605]]}}
```

### `POST /api/trips`

Requires `Idempotency-Key`. Request:

```json
{"requestText":"Get gas and arrive at Avalon Mall","destination":{"name":"Avalon Mall, NL, Canada","latitude":47.561377,"longitude":-52.754352,"source":"Simulated (Avalon fixture replay)"},"stops":[{"name":"Simulated gas","source":"Simulated"}],"route":{"distanceMeters":3859.8,"durationSeconds":384.7}}
```

`stops` (in visiting order) and `destination.source` are optional. Unknown fields,
such as an origin, coordinates for stops, or route geometry, are ignored.

Response:

```json
{"trip":{"id":"00000000-0000-0000-0000-000000000001","status":"confirmed","request_text":"Get gas and arrive at Avalon Mall","route_distance_meters":3859.8,"route_duration_seconds":384.7,"route_geometry":null,"created_at":"2026-01-01T12:00:00.000Z","stops":[{"id":"00000000-0000-0000-0000-000000000002","position":0,"place_name":"Simulated gas","provider_place_id":null,"latitude":null,"longitude":null,"source":"Simulated"},{"id":"00000000-0000-0000-0000-000000000003","position":1,"place_name":"Avalon Mall, NL, Canada","provider_place_id":null,"latitude":47.561377,"longitude":-52.754352,"source":"Simulated (Avalon fixture replay)"}]},"idempotentReplay":false}
```

Missing `Idempotency-Key` or invalid trip JSON returns `400`; database/save
failures generally return `500`.

### `GET /api/trips`

Example response:

```json
{"trips":[{"id":"00000000-0000-0000-0000-000000000001","status":"confirmed","request_text":"Get gas and arrive at Avalon Mall","route_distance_meters":3859.8,"route_duration_seconds":384.7,"route_geometry":null,"created_at":"2026-01-01T12:00:00.000Z","stops":[{"id":"00000000-0000-0000-0000-000000000002","position":0,"place_name":"Simulated gas","provider_place_id":null,"latitude":null,"longitude":null,"source":"Simulated"},{"id":"00000000-0000-0000-0000-000000000003","position":1,"place_name":"Avalon Mall, NL, Canada","provider_place_id":null,"latitude":47.561377,"longitude":-52.754352,"source":"Simulated (Avalon fixture replay)"}]}]}
```

### `DELETE /api/trips/:id`

Returns `204` with no response body on success; `404 {"error":"Trip not found"}`
when absent.

### `GET /health`

Response: `{"status":"ok"}`

### `GET /health/database`

Successful response: `{"status":"ok","database":"connected"}`

Database failure: `503 {"status":"error","database":"unreachable"}`

## Database schema

The schema reserves identity/session/evaluation areas for future work; only
trip-confirmation and stop persistence are used by the current
application. There is no implemented retention policy or scheduled purge.

- **users:** `id`, `created_at`. Reserved: authentication and owner identity;
  not used by the current trip flow.
- **sessions:** `id`, `user_id`, `created_at`. Reserved: short-lived session
  context; not used by the application.
- **trips:** `id`, `user_id`, `session_id`, `status`, `idempotency_key`,
  `request_text`, route distance/duration, reserved `route_geometry`,
  `created_at`. Used: request/status/idempotency/distance/duration/timestamps;
  reserved/not used: owner/session links and route geometry.
- **stops:** `id`, `trip_id`, `position`, `place_name`,
  `provider_place_id`, latitude/longitude, `source`. Holds each stop in visiting
  order, then the destination last. Coordinates are saved for the destination
  only; provider-place ID is currently not populated.
- **preferences:** `id`, `user_id`, `key`, `value`, unique `(user_id,key)`.
  Reserved: persisted personalization; not read or written by the current
  application.
- **eval_events:** `id`, `trip_id`, `event_type`, `payload`, `created_at`.
  Reserved: evaluation trace/quality events; not populated by runtime or the
  current scripted evaluation runner.

Retention: user-controlled, trips are kept until the user deletes them; no automatic purge (a production version would add a time-based purge).

## AI orchestration

The constraint-extraction model call and the trip-orchestration model call are
independent and are started together. The orchestrator proposes structured
tool calls. The server checks the allow-list, validates arguments/results with
Zod, executes through the selected maps adapter, validates tool output, and
feeds tool results back to the model. When the origin is known, planning finishes as
soon as the destination is found and routed, so a normal request uses two Gemini
calls. A place that does not exist becomes a question, not a retry.

Once the destination and constraints are known, server code (not the model) finds
the closest place for each stop, compares stop orders using a travel-time matrix,
routes through the stops in one call, and checks the deadline. If the trip does not
fit, it works out the fewest preferred stops to drop.

The complete planning request has a 10-second server deadline. If finding the stops
would exceed it, the response uses the lower-bound estimate instead. The current
frontend wait limit is 12 seconds.

## Known limitations

- No authentication or trip ownership is implemented.
- Database access uses the application/database owner setup rather than a
  documented least-privilege role.
- CORS is not restricted to a specific production origin.
- `/api/plan` and `/api/maps/autocomplete` have IP rate limiting; other APIs do not.
- HeiGIT place lookups share a quota of 3000 per day, measured December 2026. Each
  pause in typing in the address box uses one.
- The Gemini free tier allows 15 calls per minute (measured December 2026), or about
  7 plans. Past that, the UI says how long to wait and offers the address box.
- Mock geocoding succeeds only for configured fixtures; unknown mock places
  return NOT_FOUND.
- Nearby-place mock results are simulated.
- Each stop is the place closest to the origin, not the one with the smallest
  detour. Only trips with 2-3 stops are reordered.
- Order words are detected anywhere in the request, so "gas and coffee, then
  Avalon Mall" also keeps the user's order.
- Order and drop advice use travel-time estimates from the matrix service; the
  final feasibility result uses the routed duration.
- Stops are searched within 2 km of the origin (a HeiGIT limit), and opening
  hours are not checked. Without an origin, stops cannot be resolved.
- When any stop cannot be resolved, the whole request falls back to a
  lower-bound estimate using the direct route, stop durations and buffer.
- Live Gemini and live provider behavior are not established by fake-model
  evaluations.
- Live geocoding is scoped to Newfoundland/Canada: Pelias requests are always
  constrained to Canada and a configurable St. John's-area focus point.
- Browser end-to-end tests are not implemented; the current UI coverage is
  build/lint validation plus API/server and scripted harness tests.
- Trace logging for end-to-end prompt/tool/API inspection is not implemented.
- A centralized prompt versioning, approval, audit, and rollback system is not
  implemented; source constants and response `promptVersion` metadata provide
  limited version identification only.
- No trace logging/redaction system or browser end-to-end test suite is
  implemented.
- Capability B currently supports deadline, and mandatory/preferred stop
  constraints; it does not support detour limits, budget,
  accessibility, opening hours, or route trade-offs.
- The prompt-injection demo is limited; it is not comprehensive or
  production-grade security.
- Confirmed trip persistence intentionally omits precise origin and route
  geometry.
