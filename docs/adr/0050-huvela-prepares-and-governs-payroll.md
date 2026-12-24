# 0050 — Huvela prepares and governs payroll; calculation is a later, separable pack capability

Status: accepted, 2026-11-14

The product scope asks Huvela to keep pay data and payroll inputs "without presuming that every operation runs payroll internally" and to integrate with whoever processes the payroll. The companies Huvela can reach mostly have their payroll run by an accounting office. A wrong Brazilian payroll is a liability, not a bug: wrong incidences, the wrong year's table and special bases are among the costliest errors, worked examples differ by a centavo depending on the rounding step, and several points still need a specialist. The open-source engines reviewed store formulas, pin nothing and model no Brazilian rule.

Huvela is therefore a pre-payroll and payroll-governance layer. It owns the pay facts, collects and freezes the inputs of each Payroll Run, hands them to the Payroll Processor, takes the Payroll Result and the Pay Statements back, and controls obligations. It computes no gross-to-net, tax, charge or net figure, and no estimate of one. It does compute what is a fact or a single-base value: day counts, twelfths, deadlines, floor checks, and input amounts from four closed Calculation Kinds whose base is one contractual fact or one fixed parameter.

The seam is the result, not an engine interface: a dated Processor Engagement per Legal Entity (`external` now, `pack_engine` later) answers a frozen Input Set with the same Payroll Result (lines per relationship and Pay Element, `source: imported | calculated`). An imported result has unknown calculation provenance; Huvela never invents Dataset Pins for it. A Brazil-pack engine is admitted only behind the pack port `payroll.engine`, with certified golden cases, a specialist's sign-off per rule version, approved classifications, `unsupported` for what it does not cover, shadow mode first (results marked `shadow`, compared with the accepted imported result, never published or filed), and a recorded parallel run per Legal Entity before a dedicated Permission switches the engagement.

Who prepared, approved, processed, reviewed, published and paid are separate recorded facts. "Closed" never implies paid, and a filing is "accepted" only with a receipt.

## Considered options

- **A payroll engine now.** Carries the liability and the yearly maintenance before any specialist validation or track record, and competes with the accountant who is the adoption channel.
- **Pre-payroll with documents only.** No reconciliation of what was sent against what came back, and a later engine would be a new product.
- **A non-authoritative estimate of net pay.** It needs the same dependencies as the calculation and is treated as the number once it leaves the screen.

## Consequences

- The cycle, the findings, the hand-off, the reconciliation and the statements work for any country; the `generic` pack runs them with no statutory content.
- Periodic eSocial events can never be filed by Huvela while no authoritative engine exists (ADR 0053).
- Termination, vacation and 13th-salary inputs are quantities; their amounts come from the processor.
- The result model must be kept engine-ready: lines, bases, pins and a source, even while every result is imported.
