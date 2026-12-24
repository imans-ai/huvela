/**
 * Who reaches the evaluation of a Candidacy (ADR 0071, ADR 0074). The evaluation group never builds
 * its own predicate: a Candidacy is reached through the candidacies group (`reachedCandidacy`: a
 * Grant reads it as a recruiter, the hiring team in its role), and a write goes through
 * `managedCandidacy` (`huvela.recruiting.manage` inside a Grant over the Opening).
 *
 * Here: the viewer's capacities on the Opening (current membership as of today, the lead flag),
 * whether a reached Candidacy is one the viewer runs, adding people to the hiring team as
 * interviewers when they are named on an Interview or asked for a scorecard ("naming someone as
 * interviewer of an Interview adds the role"), and the reader the questionnaire engine checks the
 * scorecards' answers against (the Candidacy as the record, so the team rule reaches it).
 */
import { linkedPersonOf } from '../../../kernel/access';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { AnswerReader } from '../../../kernel/questionnaire';
import type { CandidacyRow, ReachedCandidacy } from '../candidacies/access';
import { candidacyKind } from '../candidacies/kinds';
import { groupErrors } from '../configuration/errors';
import { CONFIDENTIAL_VIEW, PARTICIPATE, RECRUITING_MANAGE, RECRUITING_VIEW } from '../configuration/kinds';
import { type OpeningRow, addInterviewers, currentMembers, findOpening } from '../openings/openings';
import { covers, grantScopes } from '../requisitions/scope';

const { refuse } = groupErrors('evaluation');

/** The viewer's current capacities on an Opening's hiring team. */
export interface TeamCapacities {
  readonly personId: Id | null;
  readonly hiringManager: boolean;
  readonly leadRecruiter: boolean;
  readonly member: boolean;
}

export async function capacitiesOn(ctx: OperationContext, openingId: Id): Promise<TeamCapacities> {
  const personId = await linkedPersonOf(ctx);
  if (personId === null) return { personId, hiringManager: false, leadRecruiter: false, member: false };
  const mine = (await currentMembers(ctx, [openingId])).filter(member => member.personId === personId);
  return {
    personId,
    hiringManager: mine.some(member => member.role === 'hiring_manager'),
    leadRecruiter: mine.some(member => member.role === 'recruiter' && member.lead),
    member: mine.length > 0,
  };
}

/** Whether the viewer runs this Opening's selection: `huvela.recruiting.manage` inside a Grant over it. */
export async function runsOpening(ctx: OperationContext, opening: OpeningRow): Promise<boolean> {
  if (!ctx.can(RECRUITING_MANAGE)) return false;
  if (!covers(await grantScopes(ctx, RECRUITING_MANAGE), opening)) return false;
  return !opening.confidential || covers(await grantScopes(ctx, CONFIDENTIAL_VIEW), opening);
}

/**
 * Adds each Person not on the Opening's current team as an interviewer, from today, through the
 * openings group (which checks they work here and records its own audit event). Refuses the
 * candidate themself.
 */
export async function ensureOnTeam(ctx: CommandContext, candidacy: CandidacyRow, personIds: readonly Id[], field: string): Promise<void> {
  if (personIds.includes(candidacy.personId)) throw refuse('invalid_input', 'candidate_cannot_evaluate', [field]);
  const opening = await findOpening(ctx, candidacy.openingId, { lock: true });
  await addInterviewers(ctx, opening, personIds);
}

/** The reader of a Candidacy's scorecards for the engine: the capability the Candidacy was reached under, about the candidate. */
export function readerOf(reached: ReachedCandidacy): AnswerReader {
  const { row } = reached;
  return {
    capability: reached.granted ? RECRUITING_VIEW : PARTICIPATE,
    subject: { personId: row.personId, legalEntityId: row.legalEntityId, unitId: row.unitId, record: { kind: candidacyKind, id: row.id } },
    reason: null,
  };
}
