/**
 * Composition registration of operation group `certifications` of the `learning` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/learning.ts`, in the group order.
 */
import { certificationKind, grantFromSealedRecord, holdingKind, reactToTrainingTrigger, recognitionKind, recordSuperseded, retrainingKind, trainingCompleted } from '../../areas/learning';
import { movementApplied } from '../../areas/people';
import { absenceReturnRecorded, awayOn } from '../../areas/time-off';
import { registerDataset } from '../../kernel/country';
import { subjectKinds } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { LocalDate } from '../../kernel/time';
import { brStatutoryCertifications } from '../../packs/br/learning/statutory-certifications';

export function register(): void {
  for (const kind of [certificationKind, holdingKind, recognitionKind, retrainingKind]) subjectKinds.register(kind, 'learning');
  registerDataset(brStatutoryCertifications);
  subscribe(trainingCompleted, {
    name: 'learning.grantHolding',
    async handle(ctx, { data }) {
      await grantFromSealedRecord(ctx, data.trainingRecordId);
    },
  });
  subscribe(recordSuperseded, {
    name: 'learning.grantCorrectedHolding',
    async handle(ctx, { data }) {
      await grantFromSealedRecord(ctx, data.trainingRecordId);
    },
  });
  subscribe(movementApplied, { name: 'learning.retrainAfterMovement', async handle(ctx, { data }) {
    if (data.type !== 'termination') await reactToTrainingTrigger(ctx, { relationshipId: data.relationshipId, date: data.effectiveDate, sourceRef: `movement:${data.movementId}`, movementType: data.type });
  } });
  subscribe(absenceReturnRecorded, { name: 'learning.retrainAfterAbsence', async handle(ctx, { data }) {
    const to = LocalDate.addDays(data.returnedOn, -1);
    const rows = await awayOn(ctx, { relationshipIds: [data.relationshipId], from: LocalDate.parse('1900-01-01'), to });
    const spells = rows.filter(row => row.absenceId === data.absenceId && !row.provisional && row.coverage === 'full_day');
    let first = data.returnedOn;
    for (const spell of spells.sort((a, b) => b.to.localeCompare(a.to))) {
      if (spell.to >= LocalDate.addDays(first, -1) && spell.from < first) first = spell.from;
    }
    await reactToTrainingTrigger(ctx, { relationshipId: data.relationshipId, date: data.returnedOn, sourceRef: `absence:${data.absenceId}:${data.returnedOn}`, absenceDays: LocalDate.daysBetween(first, data.returnedOn) });
  } });
}
