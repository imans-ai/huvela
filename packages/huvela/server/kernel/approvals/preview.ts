/**
 * Who would decide a request before it is sent: the route a new case with these facts would start
 * with, and for each stage that applies, the people its rules resolve to today, after the same
 * exclusions a case applies (the requester, the subject, the persons the Request Type computes).
 * For a form's consequence panel; it opens nothing and decides nothing.
 *
 * A later stage is resolved as of today too, so its people may differ when it activates; a
 * management change re-resolves an open case anyway. A stage nobody can decide says so (`blocked`),
 * and one decided by the fallback holder or the requester's sole authority says that. Each stage
 * carries its quorum, and an approver who is the requester is marked `you`, so a form can read the
 * route as "You, then HR".
 */
import { linkedPersonOf } from '../access';
import { type OperationContext, defineQuery } from '../http';
import type { Id } from '../ids';
import { people } from '../people-port';
import type { LocalDate } from '../time';
import { type Candidate, type StagePlan, planStage } from './domain/cases';
import type { Facts, Quorum } from './domain/routes';
import { approvalUserId, refuse, stagesThatApply } from './engine';
import { approvalsToday } from './kinds';
import { type CaseSubject, requestType } from './ports';
import { type ResolutionScope, candidatesOf, excludedPersonsOf, exclusionsOf } from './resolve';
import { routeFor } from './variants';

/** One person a stage would ask. */
export interface PreviewApprover {
  readonly personId: Id | null;
  readonly name: string | null;
  /** The requester themselves (only when a stage falls to their sole authority), so a page can say "You". */
  readonly you: boolean;
}

/** One stage of the route, as it would resolve today. */
export interface PreviewStage {
  readonly key: string;
  /** The stage's name as the administrator wrote it, or a copy key for a route in code. */
  readonly label: string | null;
  /** `seats`: its own approvers; `fallback`: the fallback holder; `sole_authority`: the requester alone; `blocked`: nobody. */
  readonly decidedBy: StagePlan['kind'];
  /** How many of its approvers must approve, as the route says. */
  readonly quorum: Quorum;
  readonly approvers: readonly PreviewApprover[];
}

export interface RoutePreview {
  readonly requestType: string;
  /** The Route Variant's name, `null` for the default route. */
  readonly routeName: string | null;
  readonly stages: readonly PreviewStage[];
  /** The day the people were resolved on. */
  readonly asOf: LocalDate;
}

export interface PreviewRouteInput {
  readonly requestType: string;
  readonly subject: CaseSubject;
  readonly facts?: Facts;
  /** Who asks; the actor's linked Person by default. */
  readonly requesterPersonId?: Id | null;
}

const candidatesOfPlan = (plan: StagePlan): readonly Candidate[] => {
  switch (plan.kind) {
    case 'seats':
      return plan.seats.flat();
    case 'fallback':
      return plan.candidates;
    case 'sole_authority':
      return [plan.candidate];
    case 'blocked':
      return [];
  }
};

/** The route a request would start with and who each stage would ask today. Writes nothing the reader sees. */
export const previewRoute = defineQuery('approvals.previewRoute', async (ctx: OperationContext, input: PreviewRouteInput): Promise<RoutePreview> => {
  const type = requestType(input.requestType);
  if (!type) throw refuse('invalid_input', 'unknown_request_type', 'requestType');
  const facts = input.facts ?? {};
  const version = await routeFor(ctx, type, facts);
  const route = version.definition;
  const on = approvalsToday(ctx);
  const excludedPersons = await excludedPersonsOf(ctx, type, { subject: input.subject, revision: 'preview', named: [] });
  const scope: ResolutionScope = { requestType: type, subject: input.subject, members: null, facts, revision: 'preview', excludedPersons, on };
  const requesterPersonId = input.requesterPersonId === undefined ? await linkedPersonOf(ctx) : input.requesterPersonId;
  const userId = await approvalUserId(ctx);
  const requester: Candidate | null = requesterPersonId || userId ? { personId: requesterPersonId, userId } : null;
  const exclusions = await exclusionsOf(ctx, scope, requester);
  const fallback = await candidatesOf(ctx, route.fallback, scope);
  const stages = await stagesThatApply(ctx, route, { relationshipId: input.subject.relationshipId ?? null, legalEntityId: input.subject.legalEntityId ?? null, facts });
  const planned: { key: string; label: string | null; quorum: Quorum; plan: StagePlan }[] = [];
  for (const { stage } of stages) {
    const seats: Candidate[][] = [];
    for (const rule of stage.approvers) seats.push(await candidatesOf(ctx, rule, scope));
    const plan = planStage({ quorum: stage.quorum, seats, fallback, exclusions, requester, soleAuthority: type.soleAuthority !== false, packRequired: Boolean(stage.requiredBy) });
    planned.push({ key: stage.key, label: stage.label ?? null, quorum: stage.quorum, plan });
  }
  const personIds = [...new Set(planned.flatMap(item => candidatesOfPlan(item.plan).map(candidate => candidate.personId)).filter((id): id is Id => id !== null))];
  const names = personIds.length === 0 ? new Map<Id, string>() : await people(ctx).displayNames(ctx, { personIds, purpose: 'everyday' });
  const isRequester = (candidate: Candidate): boolean => requester !== null
    && ((candidate.personId !== null && candidate.personId === requester.personId) || (candidate.userId !== null && candidate.userId === requester.userId));
  return {
    requestType: type.key,
    routeName: version.name,
    asOf: on,
    stages: planned.map(item => ({
      key: item.key,
      label: item.label,
      decidedBy: item.plan.kind,
      quorum: item.quorum,
      approvers: candidatesOfPlan(item.plan).map(candidate => ({
        personId: candidate.personId,
        name: candidate.personId ? names.get(candidate.personId) ?? null : null,
        you: isRequester(candidate),
      })),
    })),
  };
});
