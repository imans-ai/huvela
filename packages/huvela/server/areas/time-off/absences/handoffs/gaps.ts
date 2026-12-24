/**
 * The attendance-gap worklist and its classification. Time tracking reports, through
 * `attendanceGaps`, the settled days a person was expected and did not appear; a specialist turns
 * each into a justified Absence, an `unjustified` one, or "no absence" handed back. Nothing is
 * classified by a job.
 *
 * Two areas can name the same fact: time tracking also lets a manager or HR record "unjustified
 * absence" as a disposition of its finding `no_marks_expected_day`. Here `classifyGap` is the
 * writer of a whole expected day; time tracking's finding resolves when the Absence appears.
 *
 * - `gapWorklist(ctx, { legalEntityId?, from?, to? })`: the open gaps the viewer reaches, without
 *   the ones already classified; `source: 'not_connected'` while time tracking does not exist.
 * - `classifyGap(ctx, { gapKey, relationshipId, date, revision, decision, typeCode?, note? })`.
 */
import { eq } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { authorize } from '../../../../kernel/access';
import { recordAuditEvent } from '../../../../kernel/audit';
import { HuvelaError } from '../../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { type Id, subjectKinds } from '../../../../kernel/ids';
import { people } from '../../../../kernel/people-port';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate, TimeZone, today } from '../../../../kernel/time';
import { absenceTypes, resolveAbsenceType } from '../../types';
import { authorizeAbout } from '../access';
import { absenceKind } from '../kinds';
import { recordForArea } from '../system-writes';
import { refuse } from './errors';
import { type AttendanceGap, attendanceGapsProvider } from './ports';
import { type GapDecision, timeOffGapClassification } from './schema';

const VIEW: PermissionCode = 'huvela.time_off.view';
const MANAGE: PermissionCode = 'huvela.time_off.manage';

/** How far back the worklist looks by default, in days. */
const DEFAULT_LOOKBACK_DAYS = 45;

export interface GapItem extends AttendanceGap {
  readonly personId: Id;
  readonly personName: string | null;
  readonly legalEntityId: Id;
}

export interface GapWorklist {
  /** `not_connected` while time tracking does not answer the port; `unavailable` when it failed. */
  readonly source: 'connected' | 'not_connected' | 'unavailable';
  readonly from: LocalDate;
  readonly to: LocalDate;
  readonly items: readonly GapItem[];
}

async function reachable(ctx: OperationContext, subject: { personId: Id; relationshipId: Id; legalEntityId: Id }): Promise<boolean> {
  try {
    await authorize(ctx, { capability: VIEW, subject, classes: ['time'] });
    return true;
  }
  catch (error) {
    if (error instanceof HuvelaError && (error.code === 'no_access' || error.code === 'no_permission')) return false;
    throw error;
  }
}

/** The open gaps the viewer reaches, oldest first. */
export const gapWorklist = defineQuery('time-off.gapWorklist', async (ctx, input: { legalEntityId?: Id | null; from?: LocalDate | null; to?: LocalDate | null }): Promise<GapWorklist> => {
  const now = today(ctx.clock, input.legalEntityId ? (await getLegalEntity(ctx, { id: input.legalEntityId })).timeZone : TimeZone.utc);
  const to = input.to ? LocalDate.parse(input.to) : LocalDate.addDays(now, -1);
  const from = input.from ? LocalDate.parse(input.from) : LocalDate.addDays(to, -DEFAULT_LOOKBACK_DAYS);
  const provider = attendanceGapsProvider();
  if (!provider) return { source: 'not_connected', from, to, items: [] };
  const legalEntityIds = input.legalEntityId ? [input.legalEntityId] : [];
  const gaps = await provider.gaps(ctx, { legalEntityIds, from, to });
  if (gaps === 'unavailable') return { source: 'unavailable', from, to, items: [] };
  const items: GapItem[] = [];
  for (const gap of gaps) {
    const facts = await people(ctx).employment(ctx, { relationshipId: gap.relationshipId });
    if (!facts) continue;
    if (!(await reachable(ctx, { personId: facts.personId, relationshipId: gap.relationshipId, legalEntityId: facts.legalEntityId }))) continue;
    items.push({ ...gap, personId: facts.personId, personName: null, legalEntityId: facts.legalEntityId });
  }
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(items.map(item => item.personId))], purpose: 'everyday' });
  return {
    source: 'connected',
    from,
    to,
    items: items.map(item => ({ ...item, personName: names.get(item.personId) ?? null })).sort((a, b) => LocalDate.compare(a.date, b.date)),
  };
});

export interface ClassifyGapInput {
  readonly gapKey: string;
  readonly relationshipId: Id;
  readonly date: LocalDate;
  readonly revision: string;
  readonly decision: GapDecision;
  /** For `justified`: the type of the Absence. `unjustified` uses the Legal Entity's type of that category. */
  readonly typeCode?: string | null;
  readonly note?: string | null;
}

const actorName = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

/** The type an `unjustified` gap becomes: the Legal Entity's active type of that category. */
async function unjustifiedType(ctx: OperationContext, legalEntityId: Id, on: LocalDate): Promise<string> {
  const offered = await absenceTypes(ctx, { legalEntityId, on });
  const type = offered.types.find(item => item.active && item.attributes.category === 'unjustified');
  if (!type) throw refuse('domain_rule_violated', 'no_unjustified_type');
  return type.code;
}

/** Classifies one gap (HR, `huvela.time_off.manage`). Once per gap; a wrong one is corrected on the Absence. */
export const classifyGap = defineCommand('time-off.classifyGap', async (ctx, input: ClassifyGapInput): Promise<{ readonly gapKey: string; readonly decision: GapDecision; readonly absenceId: Id | null }> => {
  const facts = await people(ctx).employment(ctx, { relationshipId: input.relationshipId });
  if (!facts) throw refuse('invalid_input', 'relationship_not_found', ['relationshipId']);
  const date = LocalDate.parse(input.date);
  const note = input.note?.trim() || null;
  const subject = { personId: facts.personId, relationshipId: input.relationshipId, legalEntityId: facts.legalEntityId };
  if (input.decision !== 'justified') {
    try {
      await authorize(ctx, { capability: MANAGE, subject, classes: ['time'] });
    }
    catch (error) {
      if (!(error instanceof HuvelaError) || (error.code !== 'no_access' && error.code !== 'no_permission')) throw error;
      await authorize(ctx, { capability: 'huvela.time.acknowledge', subject, classes: ['time'] });
    }
  }

  let typeCode: string | null = null;
  if (input.decision === 'justified') {
    if (!input.typeCode) throw refuse('invalid_input', 'type_required', ['typeCode']);
    const type = await resolveAbsenceType(ctx, { code: input.typeCode, legalEntityId: facts.legalEntityId, on: date });
    if (type.attributes.category === 'unjustified') throw refuse('invalid_input', 'type_not_justified', ['typeCode']);
    typeCode = type.code;
  }
  else if (input.decision === 'unjustified') typeCode = await unjustifiedType(ctx, facts.legalEntityId, date);

  const category = typeCode ? (await resolveAbsenceType(ctx, { code: typeCode, legalEntityId: facts.legalEntityId, on: date })).attributes.category : 'other';
  if (input.decision === 'justified') await authorizeAbout(ctx, { capability: MANAGE, ...subject, category });
  const provider = attendanceGapsProvider();
  if (!provider) throw refuse('domain_rule_violated', 'gaps_not_connected');
  const gaps = await provider.gaps(ctx, { legalEntityIds: [facts.legalEntityId], relationshipId: input.relationshipId, from: date, to: date });
  if (gaps === 'unavailable' || !gaps.some(gap => gap.key === input.gapKey && gap.revision === input.revision && gap.relationshipId === input.relationshipId && gap.date === date)) {
    throw refuse('version_conflict', 'gap_changed');
  }
  if (typeCode === null) {
    await provider.handBack(ctx, { key: input.gapKey, relationshipId: input.relationshipId, date, revision: input.revision, note });
    await recordAuditEvent(ctx, { action: 'time-off.gap.classified', subject: { kind: subjectKinds.parse('employment_relationship'), id: input.relationshipId, personId: facts.personId } });
    return { gapKey: input.gapKey, decision: input.decision, absenceId: null };
  }

  let absenceId: Id | null = null;
  const [row] = await ctx.tx.insert(timeOffGapClassification).values({
    organizationId: ctx.organization.id,
    relationshipId: input.relationshipId,
    personId: facts.personId,
    legalEntityId: facts.legalEntityId,
    gapKey: input.gapKey,
    gapRevision: input.revision,
    date,
    decision: input.decision,
    typeCode,
    note,
    decidedAt: ctx.clock.now(),
    decidedBy: actorName(ctx),
  }).returning();
  if (!row) throw new Error('time-off: the classification was not written');

  if (typeCode !== null) {
    const written = await recordForArea(ctx, {
      relationshipId: input.relationshipId,
      typeCode,
      startsOn: date,
      endsOn: date,
      note,
      origin: 'gap',
      originRef: row.id,
      state: 'confirmed',
    });
    absenceId = written.id;
    await ctx.tx.update(timeOffGapClassification).set({ absenceId }).where(eq(timeOffGapClassification.id, row.id));
  }
  await recordAuditEvent(ctx, {
    action: 'time-off.gap.classified',
    subject: absenceId
      ? { kind: absenceKind, id: absenceId, personId: facts.personId, legalEntityId: facts.legalEntityId, employmentRelationshipId: input.relationshipId }
      : { kind: subjectKinds.parse('employment_relationship'), id: input.relationshipId, personId: facts.personId, legalEntityId: facts.legalEntityId, employmentRelationshipId: input.relationshipId },
    changes: [{ table: timeOffGapClassification, id: row.id, fields: [timeOffGapClassification.decision, timeOffGapClassification.absenceId] }],
  });
  return { gapKey: input.gapKey, decision: input.decision, absenceId };
});
