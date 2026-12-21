# Decisions

Record meaningful architecture decisions here in short entries:
decision, alternatives considered, and why.

## 2026-12-19 — Migrate ORS API host

Decision: use `https://api.heigit.org` as the shared API root, derive
`/openrouteservice` and `/pelias` service paths, and send the ORS key in the
Authorization header instead of the URL.

Alternatives: keep the retired `api.openrouteservice.org` host; configure
separate geocoding and directions roots; continue using query-string API keys.

Why: the old host returned HTTP 410. A single configurable HeiGIT root keeps
provider configuration centralized while the derived service paths reflect the
current geocoding and directions services.

## 2026-12-20 — Recorded provider fixtures

Decision: start with one recorded Avalon Mall geocode snapshot and one simple
St. John's route snapshot, replayed by the mock maps adapter for deterministic
tests.

Alternatives: synthetic-only fixtures; Avalon Mall geocoding only; a broader
initial set covering geocoding, nearby places and routes.

Why: two real snapshots cover the adapter's main happy paths while keeping the
first fixture set small. The fixtures are provider-recorded data, not live
provider calls or a claim of guaranteed current conditions.
