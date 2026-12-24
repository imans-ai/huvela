# 0151 — Safety, occupational health and wellbeing are three areas, and safety never reads health data

Status: accepted, 2026-11-14

## Context

Health, safety and wellbeing mix three kinds of information with different readers: working conditions and prevention (exposure, training, equipment, incidents, the committee), which managers, safety staff and payroll use; a person's fitness, restrictions and exams, which are health data; and support programmes, where the employer must not learn who sought help. In one area the exam tables would sit one join away from an incident report or a storeroom list, and the promise that a safety technician never sees exam history would rest on every query being written carefully.

## Decision

- `safety` owns exposure, requirement rules, Safety Authorizations, protective equipment, incidents and the accident report, Actions, the committee, technical documents and obligations, and the psychosocial risk assessment (it is part of the risk inventory, not a wellbeing programme and not a climate survey).
- `occupational-health` owns exams, Fitness Determinations, Work Restrictions, Accommodations, Adaptation Plans, the quota assessment and the medical-record custody pointer. It may import `safety`.
- `safety` never imports `occupational-health`. What it needs from health arrives through ports that occupational health implements in the composition root and that return operational conclusions only: whether the medical prerequisite of an activity is met, exam findings in the shared requirement shape, and an instruction to exclude a person from a group with no reason.
- `wellbeing` owns programmes and support channels and imports neither. It stores no record of anyone's use of a confidential service.
- The boundary lint enforces the direction; `journeys`, `assets`, time off, learning and payroll are reached through registries, ports and events.

## Alternatives considered

- **One area with operation groups.** The simplest to register, and the easiest in which to join an incident to an exam "just this once".
- **Two areas with wellbeing inside occupational health.** The physician's profile would reach participation in a support programme.
- **Psychosocial assessment with wellbeing.** Recreates the error of treating an organisational risk assessment as a mental-health programme.

## Consequences

- A clerk in a small company may hold three Grants; profiles combine by design (ADR 0008).
- Safety's clearance for a critical activity is assembled from its own facts plus one word from health; a manager or a roster learns "not cleared" and never why.
- The requirement matrix is one read with one result shape, while the fulfilment of each kind stays with its owner.
