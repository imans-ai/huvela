/**
 * The `generic` Country Pack's implementation of the `time-off.treatment` port: one segment whose
 * treatment follows the effects the type declares (a starter type's, or an Organization type's).
 * Nothing statutory: what the effects do not say is `needs_review`. Registered from the `time-off`
 * area's `absences` composition part.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type AbsenceTreatmentPort, type PlannedSegment, type SegmentPlanInput, absenceTreatmentPort } from '../../../areas/time-off/ports';
import { generic } from '../pack';

function segments(input: SegmentPlanInput): readonly PlannedSegment[] {
  const effects = input.type.effects;
  const paid = effects !== null && effects.pay !== 'unpaid';
  return [{
    kind: 'main',
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    treatment: {
      contractEffect: effects === null ? 'interruption' : (paid ? 'interruption' : 'suspension'),
      payer: effects === null ? 'pending' : (paid ? 'employer' : 'none'),
      serviceTimeCounts: effects === null ? 'needs_review' : effects.countsAsService,
      countsForVacationAcquisition: 'needs_review',
      countsForAnnualBonus: 'needs_review',
      depositsDue: 'needs_review',
      status: effects === null ? 'provisional' : 'final',
      basisKey: effects === null ? 'huvela.pack.generic.time_off.treatment.undeclared' : 'huvela.pack.generic.time_off.treatment.declared',
      legalSource: null,
      pack: generic.code,
      release: generic.release,
      pins: [],
    },
  }];
}

const implementation: AbsenceTreatmentPort = { segments };

export const genericAbsenceTreatment = implementPort(generic, absenceTreatmentPort, implementation, {
  level: 'partial',
  notes: ['huvela.pack.generic.time_off.notes.records_only'],
});
