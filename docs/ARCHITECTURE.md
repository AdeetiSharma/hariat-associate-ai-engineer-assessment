# Architecture

## System overview

The React client provides request entry, geolocation, Leaflet map display,
constraint information, Confirm, and trip history. The Express server owns
model calls, tool execution, maps-provider adapters, trip APIs, and PostgreSQL
access.

```mermaid
flowchart TB
  subgraph B["Browser (untrusted client)"]
    UI["React + Leaflet UI<br/>request box · map · history"]
  end
  subgraph S["Express server (trusted: all decisions and checks)"]
    API["REST API<br/>/api/plan · /api/trips · /api/maps"]
    EX["Constraint extraction<br/>prompt extract.v3"]
    ORCH["Orchestrator loop<br/>prompt planner.v3 · max 6 steps · 2 retries"]
    VAL["Allow-list + Zod checks<br/>arguments in · results out"]
    TOOLS["Tool registry<br/>geocode_place · search_nearby_places · compute_route"]
    FEAS["Deadline feasibility<br/>plain code, no AI"]
    ADP["Maps adapter"]
    MOCK["Mock fixtures<br/>labelled Simulated"]
    DB[("PostgreSQL<br/>trips · stops")]
  end
  subgraph T["Third-party services (output treated as untrusted)"]
    GEM["Google Gemini"]
    ORS["HeiGIT / OpenRouteService"]
  end
  UI -->|"text + optional origin"| API
  API --> EX
  API --> ORCH
  EX <-->|"JSON constraints"| GEM
  ORCH <-->|"proposes one action"| GEM
  ORCH --> VAL --> TOOLS --> ADP
  ADP --> ORS
  ADP --> MOCK
  EX --> STOPS["Multi-stop planner<br/>places · order · drop advice"]
  ORCH -->|"destination"| STOPS
  STOPS --> TOOLS
  EX --> FEAS
  TOOLS -->|"validated results"| FEAS
  API -->|"confirmed trip"| DB
  API -->|"plan built from tool results"| UI
```

The model and its output are untrusted. Server-side allow-listing and Zod
validation are required before tool arguments/results are accepted; a model
proposal is not privileged code or authorization.

## Request flow

1. The frontend sends natural-language text and, optionally, browser origin
   coordinates to `POST /api/plan`.
2. Constraint extraction sends a separate Gemini request for deadline,
   destination, and stop constraints. Its user text is wrapped as untrusted
   data.
3. The orchestrator sends a separate Gemini request. The model proposes a
   structured tool call, clarification, or plan.
4. The server checks the proposal against the allow-list, validates arguments,
   executes a registered tool, validates the result, and feeds tool output back
   to the model. When the origin is known, the server routes to the destination
   and finishes the plan itself, without another model call.
   If several places match, the response is a question with up to 5 of them as
   options. For a vague destination such as "the mall", the server looks up the
   user's own words to find options. Choosing one resubmits the request with that
   place, which skips the planner model and geocoding.
5. The route builds a structured response containing plan, destination, route,
   constraint metadata, unavailable notes, and/or an unknown-stop limitation.
6. A 10-second overall server deadline bounds the extraction/orchestration
   work. The frontend currently uses a 12-second `AbortController` wait limit.
   Aborting the browser request does not prove that server-side processing
   stopped.

Constraint extraction and orchestration are independent in the current route:
they are started concurrently. Constraint extraction is not consumed by
`runTripOrchestrator`.

## Model and prompt configuration

The default configured model is `gemini-3.1-flash-lite`
(`GEMINI_MODEL=gemini-3.1-flash-lite` in `.env.example`). The model adapter
stops waiting for a call after 3.5 seconds and tries once more, with the SDK's
10-second HTTP timeout behind that. The repository does not claim
additional parameters unless explicitly set in code; this adapter only sets
the model, contents, JSON response type, and HTTP timeout.

The prompt strategy uses separate extraction and orchestration calls. Extraction
asks Gemini for JSON constraints and wraps user text as untrusted data.
Orchestration asks for JSON tool call/question/plan and wraps prior tool
results/place data in an untrusted-data block.

Tool schemas are Zod runtime schemas. Representative tool arguments/results:

- `geocode_place`: `{ text: string }`; adapter result contains source/name,
  latitude/longitude, and providerPlaceId, or source/candidates when there is
  no exact or single prefix match. Text that is only a stop category is rejected.
- `search_nearby_places`: latitude, longitude, optional category/radius;
  adapter result contains source and places.
- `compute_route`: at least two coordinate pairs and optional profile; result
  contains source/distance/duration/geometry.

The final plan schema requires a non-empty summary and at least one non-empty
step, plus evidence from successful tool outputs.

## Timeout and retry policy

- Server overall planning deadline: 10 seconds.
- Gemini adapter: 3.5 seconds per attempt, with one retry after a stalled call or a
  5xx error. The SDK's HTTP timeout is 10 seconds.
- Frontend wait: 12 seconds in the current `AbortController` implementation;
  the requested 10-second frontend target is not the implemented value.
- Orchestrator: maximum 6 steps.
- Tool retry limit: maximum 2 retries per tool.

Retries and timeouts are not cancellation guarantees.

- A place that is not found is not retried; the user is asked instead.
- Gemini quota errors are not retried, because the provider asks for a wait of up to
  a minute. The API returns `503` with the wait time and the UI shows it next to the
  address box.

## Responsibility boundaries

### Orchestrator

`server/src/ai/orchestrator.js` controls model proposals and loop limits. It:

- allows at most 6 steps and 2 retries per tool;
- rejects unknown tools;
- validates proposal JSON;
- asks for clarification for ambiguous place terms;
- executes allowed tools;
- validates tool arguments/results;
- requires tool evidence before accepting a final plan;
- prevents one tool call's failure from being counted as another tool's retry.

The final plan schema requires a non-empty summary and at least one non-empty
step. Evidence checks prevent unrelated tool output from unlocking the final
plan.

### Deterministic constraint layer

`server/src/planning/deadlineFeasibility.js` performs deadline arithmetic. Its
current single-route calculation adds route duration, known stop durations,
and a 5-minute buffer. The model is not expected to perform arithmetic.

For constraints with stops, `server/src/planning/multiStopRoute.js` runs after the
destination is geocoded. It searches near the origin through the validated tool
registry, picks the closest place for each stop, and makes one `compute_route`
call with origin, ordered stops, and destination. The result uses
that real duration plus stop times and the buffer: feasible with spare minutes,
or infeasible with minutes over. The model never supplies a stop location.

`server/src/planning/stopOrder.js` decides the order. One duration-matrix request
covers every pair of points; for 2-3 stops the code compares every order (at most
6) and picks the fastest if it saves at least 1 minute, unless the request fixes
the order. The same matrix is
used to find the fewest `prefer` stops to drop when a trip is infeasible, choosing
the most spare time on a tie; `must` stops are never dropped. The matrix is
server-only: it is not in the model's tool allow-list. If it is unavailable, the
trip is still routed in the user's order.

If any stop cannot be resolved (no origin, no result, provider failure, or no
request time left), the older lower-bound check on the direct route is used
instead, and the response gives the reason. Lower-bound fits are not presented
as confirmed feasibility.

## Tool validation

Tool definitions have Zod argument and result schemas. The registry:

- contains `geocode_place`, `search_nearby_places`, and `compute_route`;
- rejects names outside the allow-list;
- validates arguments before execution;
- validates adapter output before returning it.

The orchestrator also validates proposal structure and final plan shape.

## Maps and real/mock components

`server/src/maps/mapsAdapter.js` defines the adapter contract.

- `mock.js` returns fixture-backed Avalon geocoding and route replay where
  configured. Unknown mock geocoding destinations return structured NOT_FOUND.
  Other mock values are simulated.
- `ors.js` contains the live HeiGIT geocoding, autocomplete, directions and nearby-place
  (OpenPOIService) implementation.
- `index.js` selects mock or ORS using `MAPS_PROVIDER`, defaulting to mock.

Mock and live calls are provider adapter concerns, not arbitrary Express tool
execution.

## Persistence and route calculations

PostgreSQL stores confirmed trip metadata, route distance/duration, idempotency
key, request text, each stop's name, position and source, and the destination.
Stop coordinates are not stored. Route geometry is reserved/unused
and trip confirmation does not persist origin or route geometry. Browser origin
location is not retained in trip history by this save flow.

The UI displays a numbered, named marker for each stop and the route line through
them. Off-route recalculation keeps the stops that have not been reached yet.

## Frontend behavior

- Geolocation is requested in the browser.
- Route/off-route checks compare the current point to the displayed route.
- A demo position and demo off-route readings can be used for recording.
- `/api/plan` failure or timeout shows the reason and a manual address fallback.
- The address box asks `GET /api/maps/autocomplete` for suggestions after 3 characters
  and a 300 ms pause, and cancels outdated requests. Choosing one goes straight to
  `/api/maps/route`, with no geocoding or model call. The server calls HeiGIT, so the
  key never reaches the browser.
- Confirm saves through `/api/trips` and history supports delete.

## Measured latency/cost and known weaknesses

Only repository-run measurements should be reported. The evaluation runner
records harness latency and labels fake-model cost as `$0 (fake model)`; those
numbers are not production latency or Gemini cost observations. No live Gemini
model run and no live-provider verification are claimed unless separately
executed and recorded.

Known weaknesses include incomplete live-provider verification, no authentication/trip
ownership, permissive CORS defaults, limited other-API rate limiting,
prompt-injection resistance limited to a demonstrated scenario, and the fact
that browser cancellation may not stop server work.

## Design for remaining capabilities

The following are design notes, not implemented capabilities.

**C — Voice:** a browser voice-capture UI would convert speech to text and
submit the same text payload to `POST /api/plan`; the existing orchestrator,
tool registry, and maps/model adapters would remain the server-side boundary,
with provider-specific speech adapters only if live transcription is added.
Design requirement: support barge-in and turn detection, confirm consequential
changes before applying them, provide a touch alternative, and avoid voice
flows that encourage phone use while driving.

**D — Memory/personalization:** a future session or authenticated identity
could read/write the reserved `preferences` table and translate selected
preferences into request context before the orchestrator call. It would plug
in behind an adapter or policy service and must not bypass tool validation,
but the table and identity/session links are not implemented in runtime flows.
Design requirement: users could inspect, edit, and delete preferences, session
context would remain separate from long-term preferences, sensitive traits
would not be inferred, and precise location history would not be retained.

**E — Predictive ETA range:** a prediction adapter could consume route,
time, and provider/context features and emit a range alongside, not instead
of, the maps route result. The orchestrator/tool registry could expose it as
a registered tool or the maps adapter could add an optional prediction field;
calibration, data sources, and UI behavior are design work.
Design requirement: show an ETA range or confidence and the main uncertainty
drivers, and label any simulated dataset as a prototype.

**F — Disruption/simulated closure:** a disruption/closure adapter could
return structured blocked-segment or delay events to the route tool or a
registered routing-context tool. The route adapters/orchestrator would need
explicit evidence handling and UI disclosure; no closure provider or
simulation is implemented.
Design requirement: show the evidence source and expected impact, and clearly
separate verified provider data from simulated data.

**G — Vision:** an image-analysis adapter could inspect a user/road image and
produce validated textual observations, which the orchestrator could consider
as untrusted tool results. Upload/storage, model policy, consent, and the
tool-registry contract are not implemented.
Design requirement: treat image results as uncertain, ask for confirmation,
and never override map data or road rules.

**H — Retrieval:** a retrieval adapter could search approved documents or
knowledge sources and return cited, validated passages for tool/evidence
context. It would be registered in the tool registry and subject to the same
allow-list/Zod/evidence checks; it would not grant the model arbitrary
repository or network access.
Design requirement: cite sources in the UI, abstain when evidence is missing
or stale, and treat retrieved text as untrusted.

**B (rest) — Unsupported route constraints:** maximum detour,
opening hours, and route trade-offs would be design extensions building on
the existing waypoint routing, with deterministic scoring and
constraints enforced outside the model; this design would never use LLM
arithmetic.

**I — Trace logging with redaction:** a trace service could emit correlation-
identified prompt-version, tool, adapter, timing, and error events. It should
default to redacting credentials, precise location, user text, and provider
payloads unless a reviewed opt-in policy allows fields; storage/access
controls and redaction tests would be required. This is design only; no trace
logging or trace redaction system is implemented.
