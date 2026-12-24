import { sql } from 'drizzle-orm';
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import { readWithAccess } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { RelationshipFacts } from '../../../kernel/people-port';
import { relationshipKind } from '../../people';

const subject = pgTable('safety_read_subject', {
  id: uuid('id'), person: uuid('person_id'), entity: uuid('entity_id'), unit: uuid('unit_id'),
});
export const safetyView = 'huvela.safety.view';
export const equipmentIssue = 'huvela.safety.equipment_issue';

export async function scopedFacts(ctx: OperationContext, capability: typeof safetyView | typeof equipmentIssue, facts: readonly RelationshipFacts[]) {
  if (facts.length === 0) return [];
  const byId = new Map(facts.map(fact => [fact.relationshipId, fact]));
  const values = sql.join(facts.map(f => sql`(${f.relationshipId}::uuid, ${f.personId}::uuid, ${f.legalEntityId}::uuid, ${f.unitId === 'unknown' ? null : f.unitId}::uuid)`), sql`, `);
  const rows = await readWithAccess(ctx, {
    capability, tables: [], subjectKind: relationshipKind, subject: { person: subject.person, relationship: subject.id, legalEntity: subject.entity, unit: subject.unit },
    fields: { directory: ['directory'], employment: ['employment'], occupational: ['health_occupational'] },
    async query({ where, select }) {
      const result = await ctx.tx.execute(sql`SELECT id, true as directory, true as employment, true as occupational, ${select.accessRules} as "accessRules", ${select.accessPersonId} as "accessPersonId" FROM (VALUES ${values}) AS safety_read_subject(id, person_id, entity_id, unit_id) WHERE ${where}`);
      return (Array.isArray(result) ? result : (result as unknown as { rows: unknown[] }).rows) as { id: Id; directory: boolean; employment: boolean; occupational: boolean }[];
    },
  });
  return rows.flatMap((row) => {
    const fact = byId.get(row.id);
    return fact ? [{ fact, directory: row.directory === true, employment: row.employment === true, occupational: row.occupational === true }] : [];
  });
}
