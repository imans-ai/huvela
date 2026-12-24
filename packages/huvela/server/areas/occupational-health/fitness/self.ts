import { and, desc, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { getDocument, readLink } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { today } from '../../../kernel/time';
import { relationshipsOf } from '../../people';
import { custodyFor } from '../custody';
import { needsFor } from '../exams/needs';
import { appointment } from '../exams/schema';
import { findExam, history, mayRead, refuse, requirePermission, SELF, tenant } from '../exams/store';
import { effectiveDeterminations, fitness } from './operations';

export const myHealth = defineQuery('occupational-health.myHealth', async (ctx, _input: Record<string, never>) => {
  requirePermission(ctx, SELF);
  const personId = await linkedPersonOf(ctx);
  if (!personId) return [];
  const out = [];
  for (const relationship of await relationshipsOf(ctx, { personId })) {
    if (relationship.recordState === 'cancelled') continue;
    const subject = { ...relationship, relationshipId: relationship.id, personId };
    if (!await mayRead(ctx, subject, SELF)) continue;
    const date = today(ctx.clock, (await getLegalEntity(ctx, { id: subject.legalEntityId })).timeZone);
    const rows = await history(ctx, subject.relationshipId);
    const evidence = await effectiveDeterminations(ctx, rows.map(row => row.id));
    const exams = [];
    for (const row of rows) {
      if (row.state === 'cancelled') continue;
      const [booking] = await ctx.tx.select({ at: appointment.at, place: appointment.place }).from(appointment)
        .where(and(tenant(ctx, appointment), eq(appointment.examId, row.id), eq(appointment.state, 'scheduled'))).orderBy(desc(appointment.id)).limit(1);
      const current = evidence.find(item => item.examId === row.id);
      const cert = current && (!current.clinical || await mayRead(ctx, subject, SELF, true));
      exams.push({ id: row.id, purpose: row.purpose, state: row.state, dueOn: row.dueOn, appointment: booking ?? null, certificate: Boolean(cert), restrictions: current?.restrictions.filter(item => item.from <= date && (!item.until || date < item.until)) ?? [] });
    }
    const needs = (await needsFor(ctx, subject, date, rows, false)).filter(row => !['satisfied', 'exempt', 'unknown'].includes(row.state));
    const standing = await fitness(ctx, { relationshipId: subject.relationshipId, date });
    out.push({ relationshipId: subject.relationshipId, needs, exams, fitness: standing, custody: await custodyFor(ctx, { relationshipId: subject.relationshipId }) });
  }
  return out;
});

export const myExamCertificate = defineQuery('occupational-health.myExamCertificate', async (ctx, input: { id: Id }) => {
  requirePermission(ctx, SELF);
  const row = await findExam(ctx, input.id);
  if (!row || !await mayRead(ctx, row, SELF)) refuse('occupational_exam', 'not_found');
  const [current] = await effectiveDeterminations(ctx, [row.id]);
  if (!current || (current.clinical && !await mayRead(ctx, row, SELF, true))) refuse('fitness_certificate', 'not_found');
  try {
    const doc = await getDocument(ctx, { id: current.certificateId });
    const versionId = current.certificateVersionId ?? doc.current?.id;
    if (!versionId) refuse('fitness_certificate', 'not_found');
    return await readLink(ctx, { versionId });
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'no_permission') refuse('fitness_certificate', 'not_found');
    throw error;
  }
});
