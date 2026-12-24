/**
 * Operation group `formalities`'s part of the `time-off` area's demo: the Formalities of the
 * story's three leaves, listed by the pack after the leaves part recorded their cases, and the
 * maternity leave's filing recorded locally with a reference that says nothing was transmitted (the
 * demo never transmits). Cleide's certificate and benefit request stay open; Hélio's return exam is
 * due at his return. Written through the group's own write paths (the demo runs without a Grant).
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import { timeOffAbsence } from '../absences/schema';
import { recordLocally } from './commands';
import { timeOffFormality } from './schema';
import { syncAbsenceFormalities } from './sync';

const KEYS = ['absence:beatriz-maternity', 'absence:cleide-sick', 'absence:helio-sick'];

async function seed(ctx: CommandContext, story: DemoStory): Promise<void> {
  const wanted = story.absences.filter(item => KEYS.includes(item.key));
  if (wanted.length === 0) return;
  const recorded = await ctx.tx.select({ id: timeOffAbsence.id }).from(timeOffAbsence)
    .where(and(eq(timeOffAbsence.organizationId, ctx.organization.id), inArray(timeOffAbsence.id, wanted.map(item => item.id))));
  const ids = new Set(recorded.map(row => row.id));
  for (const absence of wanted) if (ids.has(absence.id)) await syncAbsenceFormalities(ctx, absence.id);
  const beatriz = wanted.find(item => item.key === 'absence:beatriz-maternity');
  if (!beatriz || !ids.has(beatriz.id)) return;
  const [filing] = await ctx.tx.select().from(timeOffFormality).where(and(
    eq(timeOffFormality.organizationId, ctx.organization.id),
    eq(timeOffFormality.absenceId, beatriz.id),
    eq(timeOffFormality.code, 'leave_filing'),
  ));
  if (!filing || filing.state !== 'open') return;
  await recordLocally(ctx, filing, {
    evidenceReference: 'Registrado pelo escritório de contabilidade; nada foi transmitido (demonstração)',
    note: 'O escritório de contabilidade informou o afastamento por fora do Huvela.',
  });
}

export const demo = { seed };
