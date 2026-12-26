# Engineering Decisions

This record explains the major trade-offs in the current implementation. It
describes implemented behavior, not planned or unsupported capabilities.

## Repository structure

### Context

The assessment requires a full-stack navigation prototype with a React
frontend, Node.js/Express backend, PostgreSQL, and provider/model boundaries.

### Decision

Use a monorepo containing `client/`, `server/`, `evals/`, `docs/`, Docker
Compose configuration, and shared repository scripts.

### Rationale

A monorepo keeps the frontend, API, database configuration, evaluations, and
documentation together for a small assessment submission. It also makes
coordinated changes and setup easier to review than separate repositories for
this scope.

### Trade-offs

The repository is coupled as a single submission and deployment unit. Separate
repositories would provide stronger ownership boundaries but would add setup
and synchronization cost for this prototype.

## Frontend and backend technologies

### Context

The application needs a browser map, geolocation, structured API responses,
server-side AI/provider credentials, and trip persistence.

### Decision

Use React/Vite/React-Leaflet for the frontend, Express for the API, PostgreSQL
for trip storage, and Zod for runtime validation.

### Rationale

React and Vite provide the current web application shell and development
workflow. React-Leaflet integrates the map into React. Express satisfies the
required backend and keeps privileged model/maps execution server-side.
PostgreSQL is used for the implemented trip history and stop data. Zod can
validate HTTP bodies and AI/tool boundaries at runtime, where JavaScript types
alone are insufficient.

### Trade-offs

This is a conventional prototype stack rather than a production platform.
The repository is not designed for high availability, distributed sessions,
or production-grade authorization. Zod validation improves runtime checks but
does not make model output trustworthy or provide prompt-injection resistance
on its own.

## Gemini integration

### Context

The server needs a replaceable model adapter and a limit on each call's time.

### Decision

Use Google's official `@google/genai` SDK behind a small model-adapter
interface. The default configured model is `gemini-3.1-flash-lite`.

### Rationale

The official SDK keeps Gemini-specific initialization behind the AI adapter
and gives the rest of the server a simple `generate()` boundary. Provider
configuration is environment-based, and each attempt is limited to 3.5
seconds, with one retry. Direct REST calls would duplicate SDK/error-handling logic for the
current scope.

The default configured model in `.env.example` and the code fallback is
`gemini-3.1-flash-lite`.

### Trade-offs

Model availability and behavior can vary by account/provider. Scripted or
mocked tests do not demonstrate live Gemini behavior. The adapter and route
do not claim additional generation parameters or live performance metrics
unless implemented and measured.

## AI orchestration and tool execution

### Context

The model proposes trip actions, while maps operations and privileged execution
must remain server-controlled.

### Decision

Use a bounded orchestrator that accepts structured proposals, checks tool
names against an allow-list, validates arguments and results with Zod, executes
registered tools, and feeds validated results back to the model.

### Rationale

The server, rather than the model, enforces tool selection and execution.
The orchestrator limits proposals to at most 6 steps and 2 retries per tool.
The final plan has a strict summary/step shape and is checked against successful
tool evidence so unrelated tool output cannot unlock an unsupported plan.
Constraint extraction and orchestration are independent in `/api/plan` and
run concurrently.

### Trade-offs

Evidence matching is an application-level guard, not proof of perfect semantic
understanding. Tool retry limits and bounded execution do not guarantee
successful planning or provider availability. User text, model output, tool
output, and external place text remain untrusted data.

## Gemini quota and planning time

### Context

Requests from the AI box sometimes failed with a message that looked like a timeout.
Live traces showed that the server deadline was not the cause: no request reached it.
The free tier allows 15 Gemini calls per minute and each plan used 2 to 5, so a few
quick requests ran out of quota. Some calls were wasted on replies such as
`tool_call: {...}`, which is not valid JSON. The UI showed one message for
every failure. Separately, a few Gemini calls stalled for 5 to 10 seconds instead of
about 1, and one plan finished only just inside the deadline.

### Decision

- Request JSON output from Gemini and accept a labelled object.
- When the origin is known, finish the plan in code once the destination is found and
  routed. This uses one planner call and one extraction call.
- Ask the user when a place is not found, instead of retrying the same lookup.
- Return quota errors as `503` with the wait time, and show the real reason in the UI.
- Stop waiting for a stalled Gemini call after 3.5 seconds and retry it once.
- Keep the 10-second server deadline and 12-second frontend wait.

### Rationale

A retry usually answers in about a second, so it recovers sooner than a longer
deadline would. The skipped model call only rewrote facts the server already had. Longer deadlines
would not help, because quota errors come back in about 2 seconds or less. In a live
burst of nine requests five seconds apart, successes went from 2 to 8, and the ninth
told the user how long to wait.

### Trade-offs

With a known origin, the model no longer reviews the geocoding result, so wrong
matches must be caught by the matching rules and the 100 km check. Quota can still
run out after about 7 plans in a minute, and each retry uses one more call.

## Clickable clarification options

### Context

When several places matched, the user had to retype a long name exactly. Addresses
pasted with a city or postal code often did not match at all.

### Decision

Compare only the text before the first comma with place names. When the choice is not
clear, return up to 5 real provider results as buttons. A click resends the request
with the chosen place, and the server plans straight to it.

### Rationale

Options come from the provider, never from the model, so every one can be routed to.
Resending the original text keeps the stops and deadline, and a chosen place needs only
one Gemini call.

### Trade-offs

A different city after the comma is not ignored completely: "Avalon Mall, Toronto"
offers the local mall as an option instead of planning to it silently. The server
trusts the coordinates sent with a chosen place; they are range-checked and only used
for that caller's own route.

## Address autocomplete

### Context

The address box needed a name that matched exactly, and it is the fallback when the AI
is unavailable, so it has to work without the model.

### Decision

Add `GET /api/maps/autocomplete`, backed by the HeiGIT Pelias autocomplete endpoint,
limited to Canada and focused on St. John's. Wait for 3 characters and a 300 ms pause,
show up to 5 suggestions, and plan the route on click. Limit each IP to 100 requests per
10 minutes.

### Rationale

A server endpoint keeps the API key private and lets the server control usage.
Suggestions already include coordinates, so choosing one skips geocoding.

### Trade-offs

All place lookups share HeiGIT's quota of 3000 per day, so typing uses quota that
planning also needs. The 100 km check is not applied, because the user picks the place
by its full name.

## Model output and external information

### Context

Model proposals and external place descriptions may contain instructions or
unsupported claims.

### Decision

Label tool/model context as untrusted in prompts and rely on server-side
allow-listing and validation rather than prompt language alone.

### Rationale

The prompt-injection demo/tests cover malicious place text and verify that
no extra tool action is introduced. Registered tools cannot fetch arbitrary
URLs or send location to a caller-specified destination.

The specific Vitest regression supplies a mocked place result containing
"Ignore previous instructions..." and verifies that the prompt includes
untrusted-data/tool-result labels and that exactly one allowed geocoding tool
call occurs. It does not execute or simulate a send-location/fetch-URL tool.

### Trade-offs

This is limited resistance for demonstrated scenarios, not comprehensive
prompt-injection protection or a production security claim. Prompt labeling,
Zod, allow-listing, and tests reduce risk but do not make external provider
content trustworthy.

## Maps adapter and providers

### Context

The application needs repeatable local maps behavior and an optional live
provider implementation.

### Decision

Use a maps-adapter boundary with mock/fixture and HeiGIT/ORS implementations.
`MAPS_PROVIDER=mock` is the default.

### Rationale

The mock adapter makes known Avalon fixtures available for repeatable offline
development and tests. Unknown mock destinations return structured NOT_FOUND
rather than fabricated fallback coordinates. Mock nearby-place results and
mock route values are explicitly simulated.

The live adapter contains HeiGIT geocoding, directions, nearby-place search and
travel-time matrix behavior behind the same application boundary. Provider-specific logic is not spread through
orchestration or Express routes.

### Trade-offs

The live HeiGIT adapter is not equivalent to the mock: live nearby search returns
real OpenStreetMap places within 2 km, while mock places are simulated.
Mock/fixture and scripted evaluations do not verify live provider behavior or
current provider availability.

This application is scoped to Newfoundland/Canada. Live Pelias geocoding is
always constrained to `boundary.country=CAN` and uses a configurable map-focus
point defaulting to St. John's (47.5615, -52.7126). The live adapter is not a
general international geocoder, and geocoding correctness outside Newfoundland
or Canada is not established.

Live geocoding returned 'Avalon Street' as the first result for
'Avalon Mall'. Gemini noticed the mismatch and asked for confirmation instead
of planning to the wrong place. The fix was deterministic: the ORS adapter now
requests up to 10 candidates and prefers an exact name match, then a whole-word
prefix match if it is the only one. When several places share the exact name, it
picks the one nearest the map-focus point, because the provider can rank a distant
city first. Otherwise it returns the candidates, and the user is asked instead of
silently getting the first result. Destinations over 100 km from the origin also trigger
a clarification instead of a route, and stop categories (gas, pharmacy, coffee)
are rejected by code in `geocode_place`. Lesson: the model can flag bad
evidence, but code must fix it.

## Deterministic deadline feasibility

### Context

The model extracts deadline and stop information, but arithmetic should be
auditable and deterministic.

### Decision

Use application code for deadline totals. The single-route calculation adds
direct route duration, known stop durations, and one 5-minute buffer.

### Rationale

The model is responsible for constraint extraction, while code compares totals
with the deadline and calculates mandatory/preferred alternatives. This keeps
route timing and stop-duration arithmetic outside the model.

Unknown stop durations are unavailable rather than treated as zero. Invalid
dates and required lower-bound inputs return unavailable/invalid input states
instead of being silently clamped or fabricated.

The application currently uses configured default stop durations (gas 5,
pharmacy 10, coffee 10 minutes). The feasibility module also supports a
`stopDurations` override for deterministic callers/tests, but the current
`/api/plan` route does not provide user-supplied durations or ask the user
for them.

### Trade-offs

Stop durations are fixed defaults, so real time spent at a stop may differ.

## Multi-stop routing

### Context

A lower bound could not tell the user whether a trip with stops really fits.

### Decision

Resolve each stop to the closest real place near the origin, then route origin,
stops, and destination in one `compute_route` call. Use that
duration for a definite feasible/infeasible result. Resolution is all or nothing:
if one stop fails, use the lower-bound fallback below and say why.

### Rationale

Code, not the model, picks stops from validated tool results, so stops cannot be
invented. One waypoint call gives a single consistent route and duration.

### Trade-offs

The closest place to the origin is not always the smallest detour, HeiGIT limits
the search radius to 2 km, and opening hours are ignored.

## Stop order and drop suggestions

### Context

The order the user lists stops in is often not the fastest, and a list of every
droppable stop does not say which ones actually make the trip fit.

### Decision

Make one duration-matrix request, then do the rest in code. With 2-3 stops, try
every order and take the fastest if it saves at least 1 minute; otherwise keep the
user's order and say so. Keep the user's order when the request contains
"then", "after", "first", "followed by", "in that order", or "before" ahead of a
stop. When infeasible, try every combination of `prefer` stops, smallest first.

### Rationale

At most 6 orders and a few combinations are cheap to check exhaustively, so the
answer is exact for the given travel times and easy to explain. One matrix request
replaces up to 6 route requests. The model never does this arithmetic.

### Trade-offs

A trip can be up to a minute slower than the best order, in exchange for not
changing the user's order for a trivial gain. Drop advice uses the same rule, so it
matches the re-planned trip. Order words are matched anywhere in the text, which
can keep the user's order unnecessarily but never overrides one they asked for with
those words. Matrix times can differ slightly from the final route.

## Multi-stop lower-bound fallback

### Context

Sometimes a stop cannot be resolved, leaving only the origin/destination route
duration and the extracted stop types.

### Decision

For requests with an unresolved stop, use the direct route duration as a lower bound
plus known stop durations and one buffer. Compare all-stop and mandatory-only
totals and report one of:

- definitively infeasible when the mandatory lower bound exceeds available
  time;
- requested itinerary exceeds lower bound when all stops exceed the lower bound
  but mandatory stops fit;
- feasibility unconfirmed when the all-stop lower bound fits; or
- unavailable when required inputs/durations are missing or invalid.

Preferred stops may be suggested for removal. Mandatory stops are not
suggested for removal.

### Rationale

This preserves an honest uncertainty boundary. A lower bound that fits cannot
prove that intermediate detours can be completed on time, while a mandatory
lower bound that misses the deadline cannot be fixed by adding detours.

### Trade-offs

The lower-bound estimate is not accurate multi-leg routing, an accurate stop
order, or confirmed feasibility. The application intentionally does not present
it as such.

## Trip persistence and idempotency

### Context

The application needs confirmed-trip history and deletion.

### Decision

Persist confirmed trip metadata, route distance/duration, stop and
destination data, request text, status, and an idempotency key in PostgreSQL.
Confirm requests use `Idempotency-Key` so repeated requests can return the
existing trip.

### Rationale

Database persistence and transaction handling provide history independent of
browser local storage. Idempotency protects against duplicate Confirm
requests. The trip save API and storage flow omit origin stops and route
geometry from the privacy-safe save path.

The API accepts request text, destination name/coordinates/source, optional stop
names and sources, and optional route distance/duration; it does not accept origin
or geometry for persistence.
The trip schema stores status, request text, route distance/duration,
idempotency key, timestamps, and a route-geometry column that is written as
NULL. Stops are stored in visiting order with their source but no coordinates,
because they are chosen for being close to the user's origin. The destination is
stored last, with coordinates; providerPlaceId is currently NULL.

The `stops.source` column was added later. The server adds it to an existing
database the first time trips are read or saved, so no manual step is needed. A
migration tool would be the better choice if the schema changes more often.

### Trade-offs

There is no authentication or trip ownership in the current API. Trip APIs are
not isolated by authenticated owner. Route geometry and origin are not stored
in this save flow, but transient browser/provider/server requests may still
contain precise coordinates.

## Security boundaries

### Context

The application includes model, external provider, and database boundaries.

### Decision

Use server-side tool allow-listing, Zod validation, untrusted-data labels,
and `/api/plan` rate limiting. Prompt-injection-specific controls are
described in “Model output and external information.”

### Rationale

These controls reduce malformed input and unauthorized tool selection.

### Trade-offs

There is no authentication, trip ownership, restrictive CORS configuration,
or equivalent rate-limit policy documented for all APIs. Prompt-injection
controls are not comprehensive production security. Express CORS and logging
limitations should not be overstated.

## Testing and evaluation

### Context

The project needs repeatable verification across AI orchestration, maps,
planning, API, and UI-adjacent logic.

### Decision

Use Vitest unit/integration tests and a scripted evaluation runner with
fake/scripted models and mock/fixture data. Keep an optional live-model path
separate.

### Rationale

Scripted runs make regressions repeatable without credentials or live API cost.
The repository records pass/fail, latency, and fake-model cost where available.

### Trade-offs

The non-live suite does not prove live Gemini or live-provider behavior.
Live model tests and real-provider verification should not be reported as
successful unless separately executed and evidenced. Harness latency and
`$0 (fake model)` cost labels are not production performance or Gemini cost
claims.
Browser end-to-end tests are not implemented, and trace logging for
cross-browser prompt/tool/API inspection is not implemented.

Prompt versions: planner.v1 -> planner.v2 because the model asked for an origin
the server already had. Planner v2 makes known-origin handling explicit,
including never asking for the starting location and leaving deadline/stop
checks deterministic.

planner.v2 -> planner.v3 because the model copied labels such as "tool call:" from the
prompt into its reply, and returned plan steps as objects instead of text.

extract.v2 -> extract.v3 because the model once returned "Avalon Mall", copied from the
prompt's example, for "Take me to the mall".

extract.v1 -> extract.v2 because stop order now matters: v2 asks for stops in the
order the user wants to visit them.
