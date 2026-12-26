# Security and Privacy

This is an assessment prototype, not a production security boundary.

## Tool restrictions

The tool registry is an allow-list for the names implemented in the application.
The orchestrator validates proposal JSON and tool arguments; tools validate
adapter results. Zod schemas reduce malformed input/output and prevent the
model from supplying arbitrary tool arguments unchecked.

These controls help, but they are not comprehensive prompt-injection defense:
model output can still be wrong or unsupported, and provider/user text is
untrusted.

## Untrusted content

The prompt labels tool results/place data and user constraint text as untrusted.
The injection demo includes malicious place text and verifies that the
orchestrator does not add extra tool actions. This demonstrates limited
resistance for the tested scenario. It does not claim robust protection against
all prompt injection.

External provider responses and place descriptions should be treated as data,
not instructions. The registered tools cannot fetch arbitrary URLs or send
location data to a caller-provided destination.

## Authentication and ownership

There is currently no authentication or user/ownership authorization for trips.
Trip APIs are available to callers of the running server and history is not
isolated by authenticated owner. Do not use this implementation for sensitive
production trip data.

## CORS and rate limiting

Express CORS is enabled with the default permissive middleware behavior. It is
not restricted to an assessed production origin list.

`/api/plan` is rate-limited per IP to 20 requests per 10-minute window.
`/api/maps/autocomplete` is limited to 100 per 10-minute window.
Other APIs have no equivalent limit.

## PostgreSQL data

Confirmed trip storage can include:

- request text;
- idempotency key;
- status;
- route distance/duration;
- destination name, coordinates and source;
- each stop's name, position and source, without coordinates;
- timestamps and database identifiers.

Stops are chosen within 2 km of the origin, so saved stop names can still suggest
roughly where a trip started.

The route geometry column is reserved/unused and Confirm does not persist
origin or route geometry in the privacy-safe trip save flow. The API schema
does not accept origin or geometry for trip persistence.

Users, sessions, preferences, and evaluation events are reserved tables/schema
areas rather than implemented identity/preference/evaluation storage in the
current trip flow.

The application/database owner role used by the Docker/local development setup
is not a least-privilege application role. Runtime SQL should not assume
database-owner separation or be described as least-privilege until narrower
roles and grants are implemented and verified.

No centralized prompt registry, approval workflow, audit history, or rollback
system is implemented. Source prompt constants and `/api/plan`
`promptVersion` metadata provide limited version identification, not complete
prompt version governance.

No browser end-to-end test suite or trace logging/redaction system is
implemented.

Capability B constraints are limited to deadlines and must/prefer stop
priorities, plus keeping a requested stop order. Detour limits, budget, accessibility, opening hours,
and route trade-offs are not supported constraint types.

## Precise location

Browser location is used in React state for live navigation/recalculation and
route requests. The trip save flow does not persist origin as a stop or persist
route geometry. No guarantee is made that every server/client log or transient
request contains no precise location.

## API keys and environment variables

Runtime secrets belong in ignored `server/.env`, not committed `.env.example`,
source, or logs:

- `GEMINI_API_KEY`
- `ORS_API_KEY`
- `DATABASE_URL` should be treated as environment configuration and may contain
  credentials.

`.env.example` contains placeholders/non-secret defaults. `GEMINI_MODEL`,
`ORS_API_BASE_URL`, `MAPS_PROVIDER`, and `PORT` are configuration values.
`MAPS_PROVIDER=mock` is the default documented in `.env.example`.

No usable API key should be committed or shared in issue/PR text.

## Third-party data flows

- User request text is sent to Google Gemini for constraint extraction and
  orchestration. Google is therefore a third-party recipient of planning text.
  This prototype may be subject to the selected Gemini account/tier free-tier
  data-use terms; the repository does not claim a particular provider data-use
  policy and the operator should verify current Google terms.
- Coordinates and route queries can be sent to HeiGIT/ORS when the live maps
  adapter is selected.
- With the live maps adapter, text typed in the address box is sent to HeiGIT through
  this server while the user types, not only on submit. The browser location is not
  sent with it.
- Mock-map mode uses local fixtures and does not send those fixture requests to
  the live HeiGIT/ORS adapter.

## Logging

The application currently has a startup console message and selected Express
error responses. The repository does not document a request logging system:
there are no established request logs to redact in this application pass.
Do not claim personal-data redaction for logs that do not exist or have not
been reviewed. Route geometry and origin are intentionally not stored in the
privacy-safe trip-confirmation flow, but transient application/provider
requests may still contain coordinates and should be handled accordingly.
