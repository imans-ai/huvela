/**
 * The lifecycles of a data-subject request and of an incident record as stage tracks, for the
 * `StageTrack` on their pages. Pure: the page supplies the copy and today's date.
 *
 * - A request: received, in progress (the person's data gathered) and answered, or closed when it
 *   was refused or withdrawn. Its stage is its state; the legal deadline sits on the last stage.
 * - An incident: recorded, assessed, communicated and closed. The communication deadlines run from
 *   the day the controller became aware, before the assessment, so they sit on the communication
 *   stage from the start; an incident assessed without relevant risk owes none, and that stage is
 *   skipped.
 *
 * Labels are copy keys under `huvela.governance.track`.
 */
import type { Stage, StageActor, StageState } from '../../kernel/visual';
import { deadlineState, nearestDuty } from './deadlines';
import type { IncidentRow, RequestRow } from './types';

export type Translate = (key: string, values?: Record<string, unknown>) => string;

export const REQUEST_STAGES = ['received', 'in_progress', 'answered'] as const;
export const INCIDENT_STAGES = ['recorded', 'assessed', 'communicated', 'closed'] as const;

const K = 'huvela.governance.track';

const actor = (name: string | null, at: string | null): StageActor[] => (name ? [{ name, at }] : []);

type RequestFacts = Pick<RequestRow, 'state' | 'outcome' | 'dueOn' | 'exportedAt' | 'registeredAt' | 'registeredByName' | 'closedAt' | 'closedByName'>;

/** The track of a data-subject request on `today`. */
export function requestTrack(request: RequestFacts, today: string, t: Translate): Stage[] {
  const { state } = request;
  const answered = request.outcome === 'refused' || request.outcome === 'withdrawn' ? 'closed' : 'answered';
  const gathering: StageState = state === 'open' ? 'waiting' : state === 'in_progress' ? 'current' : request.exportedAt ? 'done' : 'skipped';
  return [
    {
      id: 'received',
      label: t(`${K}.request.received`),
      state: state === 'open' ? 'current' : 'done',
      actors: actor(request.registeredByName, request.registeredAt),
    },
    {
      id: 'in_progress',
      label: t(`${K}.request.in_progress`),
      state: gathering,
      stateLabel: request.exportedAt ? t(`${K}.request.gathered`) : gathering === 'skipped' ? t(`${K}.request.not_gathered`) : null,
    },
    {
      id: 'answered',
      label: t(`${K}.request.${answered}`),
      state: state === 'closed' ? 'done' : 'waiting',
      stateLabel: state === 'closed' && request.outcome ? t(`huvela.governance.outcomes.${request.outcome}`) : null,
      actors: state === 'closed' ? actor(request.closedByName, request.closedAt) : [],
      dueOn: state === 'closed' ? null : request.dueOn,
      overdue: state !== 'closed' && request.dueOn !== null && deadlineState(request.dueOn, today) === 'overdue',
    },
  ];
}

type IncidentFacts = Pick<IncidentRow, 'state' | 'relevantRisk' | 'duties' | 'recordedAt' | 'recordedByName' | 'assessedAt' | 'assessedByName'>;

/** The track of an incident record on `today`. */
export function incidentTrack(incident: IncidentFacts, today: string, t: Translate): Stage[] {
  const { state, relevantRisk } = incident;
  const made = incident.duties.filter(duty => duty.standing === 'done').length;
  const owed = incident.duties.length;
  const pending = nearestDuty(incident);
  let communicated: StageState;
  if (relevantRisk === false) communicated = 'skipped';
  else if (state === 'closed' || (relevantRisk === true && made === owed)) communicated = 'done';
  else communicated = state === 'assessed' ? 'current' : 'waiting';
  return [
    {
      id: 'recorded',
      label: t(`${K}.incident.recorded`),
      state: state === 'open' ? 'current' : 'done',
      actors: actor(incident.recordedByName, incident.recordedAt),
    },
    {
      id: 'assessed',
      label: t(`${K}.incident.assessed`),
      state: relevantRisk === null ? 'waiting' : 'done',
      stateLabel: relevantRisk === null ? null : t(relevantRisk ? 'huvela.governance.incidents.assess.relevant' : 'huvela.governance.incidents.assess.not_relevant'),
      actors: relevantRisk === null ? [] : actor(incident.assessedByName, incident.assessedAt),
    },
    {
      id: 'communicated',
      label: t(`${K}.incident.communicated`),
      state: communicated,
      stateLabel: communicated === 'skipped' ? t('huvela.governance.incidents.none_owed') : owed > 0 ? t(`${K}.incident.made`, { made, of: owed }) : null,
      dueOn: pending?.dueOn ?? null,
      overdue: pending?.dueOn ? deadlineState(pending.dueOn, today) === 'overdue' : false,
    },
    {
      id: 'closed',
      label: t(`${K}.incident.closed`),
      state: state === 'closed' ? 'done' : 'waiting',
    },
  ];
}
