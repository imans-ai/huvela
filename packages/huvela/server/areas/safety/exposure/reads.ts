import { defineQuery, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate, today } from '../../../kernel/time';
import { relationshipsOf } from '../../people';
import { getLegalEntity } from '../../../kernel/structure';
import { isExcluded, visibleFacts } from './assignments';
import { VIEW } from './model';
import { hazardKeys, permission, readReviews, versionOf } from './store';

export interface ExposureView {
  state: 'known' | 'unknown' | 'under_review';
  assignments: { groupId: Id; groupVersionId: Id; activities: string; hazards: { category: string | null; code: string }[] }[];
}

async function exposureOn(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate }, facts: Awaited<ReturnType<typeof visibleFacts>>, pending: boolean): Promise<ExposureView> {
  const assignments: ExposureView['assignments'] = [];
  for (const fact of facts) {
    if (!fact.groupId || !fact.groupVersionId || !fact.from || fact.to === undefined || fact.from > input.date || (fact.to && fact.to <= input.date)) continue;
    if (await isExcluded(ctx, input.relationshipId, fact.groupId, input.date)) continue;
    const { activities, hazards } = await versionOf(ctx, fact.groupVersionId);
    assignments.push({ groupId: fact.groupId, groupVersionId: fact.groupVersionId, activities: fact.activities ?? activities, hazards: hazards.map(({ category, code }) => ({ category, code })) });
  }
  return { state: pending ? 'under_review' : assignments.length ? 'known' : 'unknown', assignments };
}

export const exposureOf = defineQuery('safety.exposureOf', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<ExposureView> => {
  permission(ctx, VIEW);
  const facts = await visibleFacts(ctx, input);
  const reviews = await readReviews(ctx, VIEW, input.relationshipId);
  const pending = reviews.some(row => (row.state === 'open' || row.state === 'proposed') && row.effectiveOn && row.effectiveOn <= input.date);
  return exposureOn(ctx, input, facts, pending);
});

export const triggerFacts = defineQuery('safety.triggerFacts', async (ctx, input: { relationshipId: Id; window: { from: LocalDate; to: LocalDate } }) => {
  permission(ctx, VIEW);
  const facts = await visibleFacts(ctx, input);
  const dates = new Set<LocalDate>();
  for (const fact of facts) {
    for (const date of [fact.from, fact.to]) if (date && date >= input.window.from && date < input.window.to) dates.add(date);
  }
  const changes = [];
  for (const effectiveDate of [...dates].sort()) {
    const previous = await exposureOn(ctx, { ...input, date: LocalDate.addDays(effectiveDate, -1) }, facts, false);
    const current = await exposureOn(ctx, { ...input, date: effectiveDate }, facts, false);
    const keys = (view: ExposureView) => JSON.stringify(hazardKeys(view.assignments.flatMap(assignment => assignment.hazards)));
    if (JSON.stringify(previous.assignments) !== JSON.stringify(current.assignments)) changes.push({ effectiveDate, hazardSetChanged: keys(previous) !== keys(current) });
  }
  return changes;
});

export const personExposure = defineQuery('safety.personExposure', async (ctx, input: { personId: Id; date?: LocalDate }) => {
  permission(ctx, VIEW);
  const rows = [];
  for (const relationship of await relationshipsOf(ctx, input)) {
    const date = input.date ?? today(ctx.clock, (await getLegalEntity(ctx, { id: relationship.legalEntityId })).timeZone);
    const result = await exposureOf(ctx, { relationshipId: relationship.id, date });
    if (result.state !== 'unknown') rows.push({ relationshipId: relationship.id, ...result });
  }
  return rows;
});
