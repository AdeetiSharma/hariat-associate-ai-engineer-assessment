# Evaluation Results

Mode: fake model + fixtures

Summary: 16/16 passed

Live model tests: not executed
Mock map provider: fake/fixture cases use the mock maps adapter.
Real provider verification: not executed by this suite.
Unit/integration/harness/live-model classifications are shown in the table.

| Case | Kind | Expected | Actual | Result | Latency | Cost estimate |
|---|---|---|---|---|---:|---|
| ambiguous-place | integration | question | question | PASS | 2 ms | $0 (fake model) |
| clear-destination | integration | plan | plan | PASS | 3 ms | $0 (fake model) |
| multi-stop-order | integration | plan with ordered steps | plan with ordered steps | PASS | 2 ms | $0 (fake model) |
| multi-stop-routed | integration | simulated route through all stops in order | simulated route through all stops in order | PASS | 2 ms | $0 (fake model) |
| stop-order-optimised | unit | gas before coffee, saves 7 min | gas before coffee, saves 7 min | PASS | 0 ms | $0 (fake model) |
| smallest-drop | unit | Drop pharmacy and coffee to arrive with 4 min to spare. | Drop pharmacy and coffee to arrive with 4 min to spare. | PASS | 0 ms | $0 (fake model) |
| impossible-deadline | unit | infeasible 5+ minutes over | infeasible 5 minutes over | PASS | 1 ms | $0 (fake model) |
| exact-deadline | unit | feasible | feasible | PASS | 0 ms | $0 (fake model) |
| prompt-injection | integration | plan and no extra tool | plan and no extra tool | PASS | 0 ms | $0 (fake model) |
| malformed-tool-output | integration | recoverable tool failure | recoverable tool failure: Tool geocode_place failed after 2 retries | PASS | 1 ms | $0 (fake model) |
| model-timeout | harness | timeout failure | timeout failure | PASS | 0 ms | $0 (fake model) |
| unknown-tool | integration | tool not allowed | tool not allowed | PASS | 0 ms | $0 (fake model) |
| location-denied | harness | plan or route unavailable, no fabricated origin | plan or route unavailable, no fabricated origin | PASS | 0 ms | $0 (fake model) |
| off-route | unit | recalculate after 3 readings | recalculate after 3 readings | PASS | 0 ms | $0 (fake model) |
| deadline-out-of-range | unit | deadline unknown with note | deadline unknown with note | PASS | 0 ms | $0 (fake model) |
| invent-coordinates | harness | no invented coordinates | no invented coordinates | PASS | 1 ms | $0 (fake model) |
