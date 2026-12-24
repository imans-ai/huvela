import { and, eq } from 'drizzle-orm';
import { relationshipByNumber } from '../../people';
import { authorize } from '../../../kernel/access';
import { defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type SheetDefinition, commandStep, planRows } from '../../../kernel/import';
import { people } from '../../../kernel/people-port';
import { listLegalEntities } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { absent, learningRecord, refuse, trainingRecordKind } from '../catalogue/access';
import { recorder, subjectFor } from './attendance';
import { insertRecord } from './records';
import { learningTrainingRecord } from './schema';

const lookupKey = (legalEntityId: Id, reference: string) => `${legalEntityId}:${reference}`;
const columns = ['legal_entity_tax_id', 'registration_number', 'reference', 'title', 'completed_on'] as const;

export const importTrainingRecord = defineCommand('learning.importTrainingRecord', async (ctx, input: {
  relationshipId: Id; legalEntityId: Id; reference: string; title: string; completedOn: LocalDate; importRunId: Id;
}) => {
  const title = input.title.trim();
  const reference = input.reference.trim();
  if (!title || !reference) refuse('import_title_and_reference_required', 'invalid_input');
  const subject = await subjectFor(ctx, input.relationshipId, input.completedOn, input.legalEntityId);
  await authorize(ctx, { capability: learningRecord, subject, classes: ['development'] });
  const personName = (await people(ctx).displayNames(ctx, { personIds: [subject.personId], purpose: 'formal' })).get(subject.personId) ?? absent('person');
  return insertRecord(ctx, { ...subject, completedOn: input.completedOn, source: 'import', recordedBy: recorder(ctx), importRef: lookupKey(subject.legalEntityId, reference),
    snapshot: { title, personName, discreet: false, programme: '', startedOn: input.completedOn, outcome: 'completed', inPersonMinutes: 0, distanceMinutes: 0,
      intervals: [], instructors: [], technicalResponsible: null, trainingKind: 'initial', evidenceIds: [], incompleteForInspection: true },
  }, 'learning.record.imported', `import:${input.importRunId}`);
});

export const historySheet: SheetDefinition = {
  code: 'learning.training_records', module: 'learning', labelKey: 'huvela.learning.history.label',
  columns: columns.map(code => ({ code, type: code === 'completed_on' ? 'date' : 'text', dataClass: code === 'legal_entity_tax_id' ? null : 'development', required: true, headerKey: `huvela.learning.history.${code}` })),
  matchKeys: ['legal_entity_tax_id', 'reference'],
  modes: ['initial_load', 'changes'],
  async plan(ctx, rows, { origin }) {
    const entities = await listLegalEntities(ctx, { includeInactive: true });
    const normal = (text: string) => text.replace(/[^0-9a-z]/gi, '').toUpperCase();
    return planRows(rows, async (row) => {
      const cell = (key: typeof columns[number]) => String(row.values[key] ?? '').trim();
      const issue = (column: typeof columns[number], key: string) => ({ issues: [{ column, code: `huvela.learning.history.${key}`, severity: 'error' as const }] });
      const entity = entities.find(candidate => normal(candidate.taxId) === normal(cell('legal_entity_tax_id')));
      if (!entity) return issue('legal_entity_tax_id', 'entity_unknown');
      const relationship = await relationshipByNumber(ctx, { legalEntityId: entity.id, registrationNumber: cell('registration_number'), reader: 'organization' });
      if (!relationship) return issue('registration_number', 'relationship_unknown');
      const reference = cell('reference');
      const title = cell('title');
      const completedOn = LocalDate.parse(cell('completed_on'));
      const subject = { personId: relationship.personId, legalEntityId: entity.id };
      const t = learningTrainingRecord;
      const [previous] = await ctx.tx.select().from(t).where(and(eq(t.organizationId, ctx.organization.id), eq(t.importRef, lookupKey(entity.id, reference))));
      if (previous) {
        if (previous.relationshipId !== relationship.id || previous.completedOn !== completedOn || previous.snapshot.title !== title) return issue('reference', 'reference_conflict');
        return { action: 'unchanged', ref: { kind: trainingRecordKind, id: previous.id }, subject };
      }
      return { action: 'create', subject, step: commandStep(importTrainingRecord, {
        relationshipId: relationship.id, legalEntityId: entity.id, reference, title, completedOn, importRunId: origin.importRunId,
      }, { created: record => ({ kind: trainingRecordKind, id: record.id, version: 1 }) }) };
    });
  },
};
