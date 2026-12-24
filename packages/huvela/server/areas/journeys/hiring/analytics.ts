import { and, eq, gte, lt, ne } from 'drizzle-orm';
import { covers } from '../../../kernel/access';
import type { Period, ReleasedCell } from '../../../kernel/analytics';
import { belowMinimum } from '../../../kernel/disclosure';
import { HuvelaError } from '../../../kernel/errors';
import { defineQuery } from '../../../kernel/http';
import { activeOnly } from '../../../kernel/privacy';
import { Instant, LocalDate } from '../../../kernel/time';
import { relationshipsOf } from '../../people';
import { kitItemsFor, kitRowsOf } from './kit';
import { HIRING_VIEW } from './kinds';
import { admissionExamOf, registeredStartChecks } from './ports';
import { journeysHiringCase as cases } from './schema';

export const hiringAnalytics = defineQuery('journeys.hiringAnalytics', async (ctx, input: { report: 'time_to_ready' | 'cleared_on_time'; period: Period }): Promise<readonly ReleasedCell[]> => {
  if (!await covers(ctx, { capability: HIRING_VIEW, classes: ['employment'], scope: {} })) throw new HuvelaError('no_access');
  const { period, report } = input;
  const from = Instant.parse(`${period.from}T00:00:00Z`);
  const until = Instant.parse(`${LocalDate.addDays(period.to, 1)}T00:00:00Z`);
  const rows = await ctx.tx.select().from(cases).where(and(
    eq(cases.organizationId, ctx.organization.id), ne(cases.state, 'cancelled'),
    activeOnly(ctx, { activity: 'journeys.hiring_cases', person: cases.personId, legalEntity: cases.legalEntityId }),
    report === 'time_to_ready' ? and(gte(cases.readyAt, from), lt(cases.readyAt, until)) : lt(cases.createdAt, until),
  ));
  const result = (state: ReleasedCell['state'], value: number | null, reason: string | null) => [{ key: report, coordinates: { measure: report }, state, value, reason }];
  if (report === 'time_to_ready') {
    const ready = rows.filter(row => row.readyAt !== null);
    if (!ready.length) return result('not_applicable', null, 'zero_denominator');
    if (belowMinimum(new Set(ready.map(row => row.personId)).size, 5)) return result('suppressed', null, 'below_minimum');
    const days = ready.map(row => Instant.durationBetween(row.createdAt, row.readyAt!).toSeconds() / 86400).sort((a, b) => a - b);
    return result('value', (days[Math.floor(days.length / 2)]! + days[Math.floor((days.length - 1) / 2)]!) / 2, null);
  }

  const eligible = new Set<string>();
  let started = 0;
  let cleared = 0;
  let unknown = 0;
  for (const row of rows) {
    if (!row.relationshipId) continue;
    const rel = (await relationshipsOf(ctx, { personId: row.personId })).find(item => item.id === row.relationshipId);
    if (!rel || rel.recordState !== 'confirmed' || rel.start < period.from || rel.start > period.to) continue;
    eligible.add(row.personId);
    started++;
    // A documented late formalization is a definite miss. Do not backfill clearances from
    // today's exam/filing statuses: the operational ports do not pin those answers to the start.
    if (row.formalizedAt && row.formalizedAt.slice(0, 10) > rel.start) continue;
    const kit = await kitRowsOf(ctx, [row.id]);
    const completed = (await kitItemsFor(ctx, row)).every(item => kit.some(doc => doc.itemKey === item.key
      && doc.state === 'complete' && doc.completedAt && doc.completedAt.slice(0, 10) <= rel.start
      && (!doc.supersededAt || doc.supersededAt.slice(0, 10) > rel.start)));
    const exam = await admissionExamOf(ctx, { relationshipId: rel.id, personId: row.personId, legalEntityId: rel.legalEntityId, kind: rel.kind, start: rel.start });
    if (row.formalizedAt && completed && exam === 'not_required' && !registeredStartChecks().length) cleared++;
    else unknown++;
  }
  if (!started) return result('not_applicable', null, 'zero_denominator');
  if (belowMinimum(eligible.size, 5)) return result('suppressed', null, 'below_minimum');
  return unknown ? result('unavailable', null, 'no_coverage') : result('value', cleared / started, null);
});
