/**
 * HR's worklist after a termination: what the reaction did that no longer stands (the termination
 * was cancelled or the relationship reinstated) and what it could not do (an absence in a closed
 * period), with HR's decisions on each.
 *
 * - `terminationWorklist(ctx, { legalEntityId? })`: the effects to restore or to handle, oldest
 *   first, through a Grant of `huvela.time_off.view`. The type of an absence shows only where the
 *   Grant carries its class.
 * - `restoreAfterTermination`: through HR's own commands and their checks (overlap, the preview
 *   token of a past write, the backdate rule): a cancelled absence is recorded again with its old
 *   dates, a shortened one is extended back to its old end; the ledger follows. A withdrawn request
 *   is not restored here: the worker asks again.
 * - `dismissTerminationEffect`: HR decides not to restore, or has handled a blocked one by hand,
 *   with a reason.
 *
 * Both commands take `If-Match` on the effect.
 */
import { and, asc, eq, getTableColumns, inArray } from 'drizzle-orm';
import { recordAuditEvent } from '../../../../kernel/audit';
import { type CommandContext, defineCommand, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { people } from '../../../../kernel/people-port';
import type { LocalDate } from '../../../../kernel/time';
import { type TypeName, typeFacts } from '../../entitlements/absence-core';
import { followAbsence } from '../../entitlements/adjustments/follow';
import { readAnchored } from '../../entitlements/access';
import { MANAGE, authorizeAbout } from '../access';
import { changeAbsence, recordAbsence } from '../commands';
import { findAbsence } from '../rows';
import { notFound, refuse } from './errors';
import { terminationEffectKind } from './kinds';
import { type TerminationAction, type TerminationEffectRow, type TerminationEffectState, type TerminationSubject, timeOffTerminationEffect } from './schema';

const E = timeOffTerminationEffect;
const RESTORED = 'huvela.time_off_changes.end_reasons.restored';
const OPEN_STATES: readonly TerminationEffectState[] = ['blocked', 'restorable'];

export interface TerminationEffectView {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly personName: string;
  readonly subjectKind: TerminationSubject;
  readonly subjectId: Id;
  readonly action: TerminationAction;
  readonly state: TerminationEffectState;
  /** `null` where the viewer's Grant does not carry `time`. */
  readonly lastDay: LocalDate | null;
  readonly previousStartsOn: LocalDate | null;
  readonly previousEndsOn: LocalDate | null;
  /** The absence's type; `null` for a request, or where the Grant does not carry its class. */
  readonly type: TypeName | null;
  readonly version: number;
}

/** The effects HR has to restore or handle, oldest first, at most 500. */
export const terminationWorklist = defineQuery('time-off.terminationWorklist', async (ctx, input: { legalEntityId?: Id | null }): Promise<{ readonly items: readonly TerminationEffectView[] }> => {
  const rows = await readAnchored<TerminationEffectRow>(ctx, {
    lens: 'hr',
    subjectKind: terminationEffectKind,
    table: E,
    query: (where, select) => ctx.tx.select({ ...getTableColumns(E), ...select })
      .from(E)
      .where(and(eq(E.organizationId, ctx.organization.id), where, inArray(E.state, [...OPEN_STATES]), ...(input.legalEntityId ? [eq(E.legalEntityId, input.legalEntityId)] : [])))
      .orderBy(asc(E.createdAt), asc(E.id))
      .limit(500),
  });
  const names = await people(ctx).displayNames(ctx, { personIds: [...new Set(rows.flatMap(row => (row.personId ? [row.personId] : [])))], purpose: 'everyday' });
  const items: TerminationEffectView[] = [];
  for (const row of rows) {
    if (!row.personId || !row.relationshipId || !row.legalEntityId || !row.subjectKind || !row.subjectId || !row.action || !row.state || row.version === undefined) continue;
    const facts = row.typeCode && row.previousStartsOn
      ? await typeFacts(ctx, { code: row.typeCode, legalEntityId: row.legalEntityId, on: row.previousStartsOn })
      : null;
    items.push({
      id: row.id,
      relationshipId: row.relationshipId,
      personId: row.personId,
      personName: names.get(row.personId) ?? '',
      subjectKind: row.subjectKind,
      subjectId: row.subjectId,
      action: row.action,
      state: row.state,
      lastDay: row.lastDay ?? null,
      previousStartsOn: row.previousStartsOn ?? null,
      previousEndsOn: row.previousEndsOn ?? null,
      type: facts?.name ?? null,
      version: row.version,
    });
  }
  return { items };
});

async function openEffect(ctx: CommandContext, effectId: Id): Promise<TerminationEffectRow> {
  const [row] = await ctx.tx.select().from(E).where(and(eq(E.organizationId, ctx.organization.id), eq(E.id, effectId))).for('update');
  if (!row) throw notFound('time_off_termination_effect');
  return row;
}

async function close(ctx: CommandContext, row: TerminationEffectRow, state: 'restored' | 'dismissed', input: { restoredAbsenceId?: Id | null; reason: string }): Promise<TerminationEffectRow> {
  const by = ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`;
  const [updated] = await ctx.tx.update(E)
    .set({ state, restoredAbsenceId: input.restoredAbsenceId ?? null, decidedAt: ctx.clock.now(), decidedBy: by, decisionReason: input.reason, version: row.version + 1 })
    .where(and(eq(E.organizationId, ctx.organization.id), eq(E.id, row.id)))
    .returning();
  await recordAuditEvent(ctx, {
    action: `time-off.termination_effect.${state}`,
    subject: { kind: terminationEffectKind, id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, employmentRelationshipId: row.relationshipId },
    reason: input.reason,
    changes: [{ table: E, id: row.id, fields: [{ column: E.state, from: row.state, to: state }, E.restoredAbsenceId, E.decisionReason] }],
  });
  return updated!;
}

export interface TerminationEffectResult {
  readonly id: Id;
  readonly state: TerminationEffectState;
  readonly version: number;
  /** The absence as it stands after a restoration. */
  readonly absenceId: Id | null;
}

const resultOf = (row: TerminationEffectRow): TerminationEffectResult => ({ id: row.id, state: row.state, version: row.version, absenceId: row.restoredAbsenceId });

/** Restores what a termination that no longer stands cancelled or shortened, through HR's commands. */
export const restoreAfterTermination = defineCommand('time-off.restoreAfterTermination', async (ctx, input: { effectId: Id; previewToken?: string | null }): Promise<TerminationEffectResult> => {
  const row = await openEffect(ctx, input.effectId);
  if (row.subjectKind !== 'absence' || !row.typeCode) {
    await authorizeAbout(ctx, { capability: MANAGE, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, category: 'other' });
    ctx.expectVersion(row.version);
    throw refuse('domain_rule_violated', 'request_not_restorable');
  }
  const absence = await findAbsence(ctx, row.subjectId);
  await authorizeAbout(ctx, { capability: MANAGE, personId: absence.personId, relationshipId: absence.relationshipId, legalEntityId: absence.legalEntityId, category: absence.category });
  ctx.expectVersion(row.version);
  if (row.state !== 'restorable') throw refuse('domain_rule_violated', 'termination_still_stands');
  const token = input.previewToken ?? null;
  let restoredId: Id = absence.id;
  if (row.action === 'cancelled') {
    const recorded = await recordAbsence(ctx, {
      relationshipId: row.relationshipId,
      typeCode: row.typeCode,
      startsOn: row.previousStartsOn,
      endsOn: row.previousEndsOn,
      dayPart: absence.dayPart,
      startTime: absence.startTime,
      endTime: absence.endTime,
      note: absence.note,
      packData: absence.packData,
      previewToken: token,
    });
    restoredId = recorded.id;
  }
  else {
    await changeAbsence(ctx, { absenceId: absence.id, endsOn: row.previousEndsOn, previewToken: token });
  }
  await followAbsence(ctx, { absenceId: restoredId, reason: RESTORED });
  return resultOf(await close(ctx, row, 'restored', { restoredAbsenceId: restoredId, reason: RESTORED }));
});

/** HR leaves an effect as it is (not restored, or handled by hand), with a reason. */
export const dismissTerminationEffect = defineCommand('time-off.dismissTerminationEffect', async (ctx, input: { effectId: Id; reason: string }): Promise<TerminationEffectResult> => {
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const row = await openEffect(ctx, input.effectId);
  const category = row.subjectKind === 'absence' ? (await findAbsence(ctx, row.subjectId)).category : 'other';
  await authorizeAbout(ctx, { capability: MANAGE, personId: row.personId, relationshipId: row.relationshipId, legalEntityId: row.legalEntityId, category });
  ctx.expectVersion(row.version);
  if (!OPEN_STATES.includes(row.state)) throw refuse('domain_rule_violated', 'effect_closed');
  return resultOf(await close(ctx, row, 'dismissed', { reason }));
});
