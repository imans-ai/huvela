import { and, eq, inArray, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { activeOnly } from '../../../kernel/privacy';
import { itemKind, learningManage, learningView, refuse, requireLearning, trainingRecordKind } from '../catalogue/access';
import { findItem } from '../catalogue/items';
import { learningItemVersion as v } from '../catalogue/schema';
import { dateOf, org } from '../delivery/assignments';
import { deliveryActivity } from '../delivery/privacy';
import { learningEnrolment as e } from '../delivery/schema';
import { learningTrainingRecord as r } from '../records/schema';
import { followupKind } from './followup';
import { effectsActivity } from './privacy';
import { reactionFor, teachesVersion } from './reaction';
import { learningEffectivenessNote as n, learningFollowup as f } from './schema';

export const saveEffectivenessNote = defineCommand('learning.saveEffectivenessNote', async (ctx, input: { itemId: Id; intendedOutcome: string; note: string }) => {
  requireLearning(ctx, learningManage);
  await findItem(ctx, input.itemId, true);
  const scope = and(org(ctx, n), eq(n.itemId, input.itemId));
  const [before] = await ctx.tx.select().from(n).where(scope);
  ctx.expectVersion(before?.version ?? 0);
  const intendedOutcome = input.intendedOutcome.trim();
  const note = input.note.trim();
  if (intendedOutcome.length > 4000 || note.length > 4000) refuse('learning_effectiveness_note_too_long', 'invalid_input');
  const [row] = before
    ? await ctx.tx.update(n).set({ intendedOutcome, note, version: before.version + 1 }).where(scope).returning()
    : await ctx.tx.insert(n).values({ organizationId: ctx.organization.id, itemId: input.itemId, intendedOutcome, note }).returning();
  await recordAuditEvent(ctx, { action: 'learning.effectiveness.noted', subject: { kind: itemKind, id: input.itemId } });
  return row!;
});

export const effectiveness = defineQuery('learning.effectiveness', async (ctx, input: { itemId: Id; sessionId?: Id }) => {
  const item = await findItem(ctx, input.itemId);
  const versions = await ctx.tx.select().from(v).where(and(org(ctx, v), eq(v.itemId, item.id))).orderBy(v.number);
  const staff = ctx.can(learningView);
  const visible = [];
  for (const version of versions) {
    if ((staff && !version.definition.discreet) || await teachesVersion(ctx, version)) visible.push(version);
  }
  if (!staff && !visible.length) refuse('learning_effectiveness_access', 'no_access');
  const ids = visible.map(version => version.id);
  const eRows = await readWithAccess(ctx, { capability: learningView, subjectKind: 'learning_enrolment', tables: e, logAllClasses: true,
    subject: { person: e.personId, relationship: e.relationshipId, legalEntity: e.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ id: e.id, personId: e.personId, state: e.state, ...select }).from(e).where(and(org(ctx, e), where,
      inArray(e.itemVersionId, ids), input.sessionId ? eq(e.sessionId, input.sessionId) : undefined,
      activeOnly(ctx, { activity: deliveryActivity, person: e.personId, legalEntity: e.legalEntityId }))),
  });
  const newer = alias(r, 'replacement_effectiveness_record');
  const records = await readWithAccess(ctx, { capability: learningView, subjectKind: trainingRecordKind, tables: r, logAllClasses: true,
    subject: { person: r.personId, relationship: r.relationshipId, legalEntity: r.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ id: r.id, snapshot: r.snapshot, ...select }).from(r)
      .leftJoin(newer, and(org(ctx, newer), eq(newer.supersedesId, r.id))).where(and(org(ctx, r), where,
        inArray(r.itemVersionId, ids), isNull(newer.id), input.sessionId ? eq(r.sessionId, input.sessionId) : undefined,
        activeOnly(ctx, { activity: 'learning.training_records', person: r.personId, legalEntity: r.legalEntityId }))),
  });
  const counted = eRows.filter(row => row.personId && !['cancelled', 'withdrawn', 'waitlisted'].includes(row.state ?? ''));
  const snapshots = records.flatMap(row => row.snapshot ? [row.snapshot] : []);
  const recordIds = records.filter(row => row.snapshot).map(row => row.id);
  const followups = await readWithAccess(ctx, { capability: learningView, subjectKind: followupKind, tables: f, logAllClasses: true,
    subject: { person: f.personId, relationship: f.relationshipId, legalEntity: f.legalEntityId },
    query: ({ where, select }) => ctx.tx.select({ id: f.id, collectionId: f.collectionId, dueOn: f.dueOn, ...select }).from(f).where(and(org(ctx, f), where,
      inArray(f.recordId, recordIds), activeOnly(ctx, { activity: effectsActivity, person: f.personId, legalEntity: f.legalEntityId }))),
  });
  const [result] = visible.length ? await ctx.tx.select().from(n).where(and(org(ctx, n), eq(n.itemId, item.id))) : [];
  const on = dateOf(ctx);
  return {
    title: visible.at(-1)?.definition.title ?? null,
    enrolled: counted.length,
    completed: snapshots.filter(entry => ['completed', 'passed'].includes(entry.outcome)).length,
    noShow: counted.filter(row => row.state === 'no_show').length,
    minutes: snapshots.reduce((sum, row) => sum + row.inPersonMinutes + row.distanceMinutes, 0),
    reactions: await Promise.all(visible.map(async version => ({ versionId: version.id, number: version.number, ...(await reactionFor(ctx, version)) }))),
    application: {
      upcoming: followups.filter(row => row.dueOn && row.dueOn > on).length,
      due: followups.filter(row => row.dueOn && row.dueOn <= on && row.collectionId === null).length,
      opened: followups.filter(row => row.collectionId).length,
    },
    result: result ? { intendedOutcome: result.intendedOutcome, note: result.note, version: result.version } : null,
  };
});
