# Golden cases: Brazilian vacation

Data, not tests: each file is a list of cases for one function of the `br` pack's vacation rules
(`../vacation/`), with its input, the expected answer, the legal provisions it exercises and the
Statutory Dataset version it was written against. A later pass runs them through the pack's port
implementations (`../regimes.ts`) and fails when an answer differs or a cited version is not one the
pack ships (`BR_VACATION_DATASET_VERSIONS`).

- `evaluate.json`: `time-off.regimes` `evaluate` (`br.clt_vacation`, `br.intern_recess`). `expected`
  lists the periods by sequence with the fields that matter to the case.
- `review.json`: `time-off.vacation` `review`. `expected.issues` lists `{ code, level }` (order
  free); `expected.acceptances` is exact.
- `settle.json`: `time-off.vacation` `settle`. `expected` lists the lots by key.

Dates and figures follow the CLT and the provisions each case cites. Not legal advice.
