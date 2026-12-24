# 0133 — Behavioural assessments are for development only and are read by share, never by Grant

Status: accepted, 2026-11-14

## Context

The market reference in Brazil is a proprietary DISC-based profile compared against a job's expected profile during hiring. The DISC model has no owner, but every vendor's items, norms and reports are proprietary, the validity of DISC for predicting performance is not demonstrated, and forced-choice scores cannot be compared between people. In Brazil the use of psychological methods, including for selection, is reserved to psychologists (Lei 4.119/1962 art. 13 §1; CFP Resolução 31/2022 classifies each instrument). LGPD art. 20 and Lei 9.029/1995 make a personality score used to decide about a person a source of liability.

## Decision

- Huvela ships a catalogue in which an Organization registers Assessment Instruments it holds rights to (or records results obtained elsewhere), and one instrument of its own: a self-description built on the public-domain IPIP 50-item Big-Five markers, offered in a locale only after a recorded translation review. It ships no DISC-style instrument and the engine gains no forced-choice item.
- The only allowed use is development. There are no candidates, no expected profile of a job, no fit score, and no sorting, filtering, column, export, aggregate, team map or event that carries a score. These are absent features, not settings.
- Taking an assessment is voluntary, recorded as an Acceptance; declining is invisible. The person sees the result first. Anyone else reads it only through a Result Share the person gives to a named person, revocable and limited in time, or as the professional who applied a supervised instrument. No Grant, Data Class or Host Role opens a result.
- A Country Pack may require a classification before an instrument is applied. In Brazil an instrument must be classified by a registered professional; a psychological test needs a named professional, its authorised mode and a feedback session; an unclassified instrument, the shipped one included, cannot be offered.

## Alternatives considered

- **An original DISC-style instrument.** An unvalidated employment test distributed under Huvela's name, closest to what the professional council could treat as a psychological method.
- **Job-profile matching, with guardrails.** The guardrails would be warnings on a screen that still sorts people.
- **Results under a Data Class (`performance`) opened by Grants.** HR and managers would read profiles by default; consent would be nominal.

## Consequences

- Recruiting cannot use assessments without amending this decision and adding an automated-decision record, a pack rule for selection and a qualified-professional gate.
- Organizations used to matching candidates against profiles will not find it here.

## Amended (2026-11-14)

Confirmed against recruiting: the `assessments` area never registers as a recruiting provider, and a Result Share cannot name a hiring team, a recruiter acting on a Candidacy or a Candidacy as recipient. An external provider returns to recruiting only an operational status and a Document.
