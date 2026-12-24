import { defineQuery } from '../../../kernel/http';
import { quotaAssessmentsNeeded, relationshipsIn } from '../../people';
import { readingDay, requirePermission } from '../exams/store';
import { namedWorklist, type WorklistInput } from '../worklist';

export const quotaWorklist = defineQuery('occupational-health.quotaWorklist', async (ctx, input: WorklistInput) => {
  const capability = 'huvela.occupational_health.quota_assess';
  requirePermission(ctx, capability);
  const records = await quotaAssessmentsNeeded(ctx, {});
  const relationships = await relationshipsIn(ctx, { legalEntityIds: records.map(row => row.legalEntityId), on: readingDay(ctx), reader: { capability },
    filters: { personIds: records.map(row => row.personId) } });
  return namedWorklist(ctx, records.map(row => ({ id: row.id, personId: row.personId, date: row.assessedOn, state: row.status,
    version: row.version,
    type: row.status === 'pending' ? 'declaration' : 'transcribed',
    relationshipId: relationships.find(rel => rel.personId === row.personId && rel.legalEntityId === row.legalEntityId)?.id ?? null })), input);
});
