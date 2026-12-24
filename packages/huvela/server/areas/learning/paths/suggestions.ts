import { and, desc, eq, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { relationshipFacts } from '../../../kernel/people-port';
import { standing } from '../../competencies';
import { jobArchitectures } from '../../org';
import { absent, learningView } from '../catalogue/access';
import { learningItem as i, learningItemVersion as v } from '../catalogue/schema';
import { dateOf, learningSelf, org } from '../delivery/assignments';
import { pathVersions } from './catalogue';
import { type SuggestionReason, reasonsFor } from './domain/suggestions';
import { sharedCareerJobs } from './ports';

export interface LearningSuggestion {
  id: Id;
  kind: 'item' | 'path';
  title: string;
  reasons: SuggestionReason[];
}

export async function canReadLearningSubject(ctx: OperationContext, fact: { personId: Id; relationshipId: Id; legalEntityId: Id },
  capability: 'huvela.learning.view' | 'huvela.learning.my_records' | 'huvela.learning.team', selfOnly: boolean) {
  const anchor = (id: Id) => sql`${id}::uuid` as unknown as AnyPgColumn;
  const subject = { person: anchor(fact.personId), relationship: anchor(fact.relationshipId), legalEntity: anchor(fact.legalEntityId) };
  const [allowed] = await readWithAccess(ctx, { capability, selfOnly, subject, subjectKind: 'employment_relationship', tables: [],
    logAllClasses: true, fields: { anchor: ['development'] },
    query: ({ where, select }) => ctx.tx.select({ id: sql<Id>`${fact.relationshipId}::uuid`, anchor: sql<boolean>`true`, ...select })
      .from(sql`(select 1) as learning_subject`).where(where),
  });
  return allowed?.anchor === true;
}

async function publishedItems(ctx: OperationContext) {
  return ctx.tx.selectDistinctOn([v.itemId], { id: v.itemId, definition: v.definition }).from(v)
    .innerJoin(i, and(org(ctx, i), eq(i.id, v.itemId), eq(i.state, 'published'))).where(org(ctx, v)).orderBy(v.itemId, desc(v.number));
}

export async function suggestibleItems(ctx: OperationContext) {
  return (await publishedItems(ctx)).filter(({ definition }) => !definition.discreet)
    .map(({ id, definition }) => ({ id, title: definition.title, state: 'published' as const }));
}

export const suggestions = defineQuery('learning.suggestions', async (ctx, input: { personId?: Id }): Promise<LearningSuggestion[]> => {
  const viewer = await linkedPersonOf(ctx);
  const personId = input.personId ?? viewer;
  if (!personId) return absent('person');
  const on = dateOf(ctx);
  const self = viewer === personId;
  const facts = (await relationshipFacts(ctx, { personIds: [personId], on })).filter(row => row.start <= on && (!row.end || row.end >= on));
  const jobs = new Set<Id>();
  const interests = new Set<Id>();
  const gaps = new Map<Id, Readonly<Record<string, string>>>();
  let reached = false;
  for (const fact of facts) {
    if (!await canReadLearningSubject(ctx, fact, self ? learningSelf : learningView, self)) continue;
    reached = true;
    if (fact.jobId && fact.jobId !== 'unknown') jobs.add(fact.jobId);
    for (const id of await sharedCareerJobs(ctx, { personId, relationshipId: fact.relationshipId })) interests.add(id);
    try {
      const view = await standing(ctx, { relationshipId: fact.relationshipId, date: on });
      if (!view.assessedHidden) {
        for (const entry of view.entries) {
          if (entry.expected && !entry.incomparable && (!entry.assessed || (entry.gap ?? 0) > 0)) gaps.set(entry.competencyId, entry.name);
        }
      }
    }
    catch (error) {
      if (!HuvelaError.is(error) || !['no_access', 'no_permission', 'not_found'].includes(error.code)) throw error;
    }
  }
  if (!reached && !self) return absent('person');
  const levels = new Set<Id>();
  if (jobs.size) {
    for (const entry of (await jobArchitectures(ctx, { jobIds: [...jobs], date: on })).values()) {
      if (entry.level) levels.add(entry.level.id);
    }
  }
  const signals = { jobs, interests, gaps, levels };
  const items = await publishedItems(ctx);
  return [
    ...items.flatMap(({ id, definition }): LearningSuggestion[] => {
      const reasons = reasonsFor(definition.competencyIds.map(competencyId => ({ kind: 'competency', id: competencyId })), signals);
      return !definition.discreet && reasons.length ? [{ id, kind: 'item', title: definition.title, reasons }] : [];
    }),
    ...(await pathVersions(ctx)).flatMap(({ pathId, definition }): LearningSuggestion[] => {
      const reasons = reasonsFor(definition.relevantTo, signals);
      return reasons.length ? [{ id: pathId, kind: 'path', title: definition.title, reasons }] : [];
    }),
  ].sort((a, b) => a.title.localeCompare(b.title));
});
