# 0123 — One new Data Class, `development`; succession records live under `talent` and are closed to their subjects and to managers

Status: accepted, 2026-11-14

## Context

Learning records, Competency Observations, career interests and mentoring are neither `employment` (every employment reader would get them) nor `performance` (a supervisor must see who is trained without a review being released). Succession records (who could succeed whom, how ready, who might leave) are the most contested judgements an employer keeps. ADR 0104 already has a sensitive class, `talent`, for potential and Talent Placements: logged, outside break-glass, never readable about oneself through a Grant, absent from the product for the person and present in the privacy export.

## Decision

- **`development`** is a non-sensitive class in the self rule and the reporting-line rule. The class alone opens nothing private: each area narrows it per record. A manager sees what the Organization asked for, approved or paid for, attendance, and Certification status; learning a person chose alone, the parts of a Career Profile, a Career Conversation the manager was not in and mentoring are visible only when the person shares them, and no Grant opens an unshared part or a private note. A `discreet` Learning Item shows its status without its title.
- **Succession records use `talent`.** Reading or writing a Succession Plan, a Successor Nomination, a pool membership, an Exit Risk Judgement or a Succession Review needs the class code and a succession capability named in the Grant, with a population that covers the post and every person shown.
- A line manager holds only `huvela.succession.propose`: they propose a plan and successors for posts in units they head and an Exit Risk Judgement or pool membership for current reports, and read only their own proposals.
- Nobody reads, through any Grant, a record about themself or the plan of a post they hold. No break-glass. No notification to a subject. No succession event leaves the area. Recruiting never reads these records.
- An Exit Risk Judgement is recorded by a person with a justification and a review-by date; nothing computes it; unrenewed, it goes stale and is disposed a year later. Potential is read from performance and never stored in `succession`.

## Alternatives considered

- **A separate sensitive class `succession`** (an earlier design). It would always be granted together with `talent`, which a planner needs to read placements, and its kernel flags would duplicate `talent`'s. The risk that a calibration Grant opens nominations is closed by the capability and by every read passing the area's entry point.
- **Derived read access for the manager of the unit.** They would see judgements about peers' reports and plans for adjacent posts.
- **No manager access at all.** Plants would keep the plan in a spreadsheet.
- **A released summary for the person.** A readiness label reads as a promise; what the person may know arrives through development actions and, on request, the privacy export.

## Consequences

- `access` gains one class, the code `huvela.talent.manage` and the participation rule with roles per area.
- The privacy notice must say that succession planning and exit-risk judgements exist; the export is produced by the privacy kernel with other people left out.
- The access cases of `succession` include a calibration-only Grant, the subject, an incumbent and a proposing manager.
