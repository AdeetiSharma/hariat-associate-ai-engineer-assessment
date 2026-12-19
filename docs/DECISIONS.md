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
