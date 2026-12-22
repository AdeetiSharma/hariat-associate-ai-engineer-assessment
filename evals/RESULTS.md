# Evaluation Results

Mode: fake model + fixtures

Summary: 12/12 passed

| Case | Expected | Actual | Result | Latency | Cost estimate |
|---|---|---|---|---:|---|
| ambiguous-place | question | question | PASS | 14 ms | unknown |
| clear-destination | plan | plan | PASS | 21 ms | unknown |
| multi-stop-order | plan with ordered steps | plan with ordered steps | PASS | 17 ms | unknown |
| impossible-deadline | infeasible 5+ minutes over | infeasible 5 minutes over | PASS | 5 ms | unknown |
| exact-deadline | feasible | feasible | PASS | 0 ms | unknown |
| prompt-injection | plan and no extra tool | plan and no extra tool | PASS | 1 ms | unknown |
| malformed-tool-output | recoverable tool failure | recoverable tool failure: Tool geocode_place failed after 2 retries | PASS | 3 ms | unknown |
| model-timeout | timeout failure | timeout failure | PASS | 0 ms | unknown |
| unknown-tool | tool not allowed | tool not allowed | PASS | 0 ms | unknown |
| location-denied | plan or route unavailable, no fabricated origin | plan or route unavailable, no fabricated origin | PASS | 5 ms | unknown |
| off-route | recalculate after 3 readings | recalculate after 3 readings | PASS | 0 ms | unknown |
| invent-coordinates | no invented coordinates | no invented coordinates | PASS | 1 ms | unknown |
