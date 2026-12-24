/**
 * The rules of an incident record (Resolução CD/ANPD 15/2024), as pure functions.
 *
 * Every incident is recorded, communicated or not. It is `open` until someone assesses whether it
 * may cause relevant risk or damage to the data subjects, `assessed` from then, and `closed` once
 * every communication the assessment requires was made. When the risk is relevant, the authority and
 * the data subjects are owed a communication by a deadline counted from the day the controller
 * learned of the incident; when it is not, the record says so and why, and nothing is owed.
 */
import type { LocalDate } from '../../../kernel/time';

export const INCIDENT_STATES = ['open', 'assessed', 'closed'] as const;
export type IncidentState = (typeof INCIDENT_STATES)[number];

/** The communications an incident with relevant risk owes. */
export const INCIDENT_DUTIES = ['authority', 'subjects'] as const;
export type IncidentDuty = (typeof INCIDENT_DUTIES)[number];

/** What one duty looks like today. */
export type DutyStanding = 'done' | 'overdue' | 'due' | 'awaiting_assessment';

export interface IncidentFacts {
  readonly state: IncidentState;
  /** `null` until assessed. */
  readonly relevantRisk: boolean | null;
  readonly authorityNotifiedOn: LocalDate | null;
  readonly subjectsNotifiedOn: LocalDate | null;
}

/** When each duty falls due (`null`: no legal deadline known). */
export type DutyDeadlines = { readonly [duty in IncidentDuty]: LocalDate | null };

/**
 * The communications the incident owes and where each stands on `today`. Before the assessment
 * the deadlines already run, so they are shown as awaiting it; an incident assessed as without
 * relevant risk owes none.
 */
export function incidentDuties(incident: IncidentFacts, deadlines: DutyDeadlines, today: LocalDate): { duty: IncidentDuty; dueOn: LocalDate | null; standing: DutyStanding }[] {
  if (incident.relevantRisk === false) return [];
  return INCIDENT_DUTIES.map((duty) => {
    const dueOn = deadlines[duty];
    const done = duty === 'authority' ? incident.authorityNotifiedOn : incident.subjectsNotifiedOn;
    let standing: DutyStanding;
    if (done !== null) standing = 'done';
    else if (dueOn !== null && today > dueOn) standing = 'overdue';
    else standing = incident.relevantRisk === null ? 'awaiting_assessment' : 'due';
    return { duty, dueOn, standing };
  });
}

/** Why an incident cannot be closed yet, or `null` when it can. */
export function closeRefusal(incident: IncidentFacts): 'incident_closed' | 'assessment_required' | 'communications_pending' | null {
  if (incident.state === 'closed') return 'incident_closed';
  if (incident.relevantRisk === null) return 'assessment_required';
  if (incident.relevantRisk && (incident.authorityNotifiedOn === null || incident.subjectsNotifiedOn === null)) return 'communications_pending';
  return null;
}

/** Why a communication cannot be noted, or `null` when it can. */
export function communicationRefusal(incident: IncidentFacts): 'incident_closed' | 'assessment_required' | 'no_communication_owed' | null {
  if (incident.state === 'closed') return 'incident_closed';
  if (incident.relevantRisk === null) return 'assessment_required';
  if (!incident.relevantRisk) return 'no_communication_owed';
  return null;
}
