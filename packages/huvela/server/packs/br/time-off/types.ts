/**
 * The `br` Country Pack's implementation of the `time-off.types` port: the statutory Absence Types
 * of its dataset `time-off.absence-types` on a fact date, with the pin. Statutory types carry no
 * declared effects: their treatment is the pack's (`./treatment.ts`). An Organization type's
 * effects are accepted as declared, except that a health category may not be declared unpaid by the
 * company before the statutory employer-paid days (the treatment of a sickness is the pack's
 * statutory type, never an Organization type). Registered from the `time-off` area's `types`
 * composition part.
 *
 * The level is `partial`: one statutory type has no eSocial motive code and the Tabela 18 motives
 * with no type of their own are not in the dataset yet (see its note).
 */
import { implementPort, readDataset } from '../../../kernel/country/ports';
import type { LocalDate } from '../../../kernel/time';
import {
  type AbsenceCategory, type AbsenceTypesPort, type DeclaredEffects, type EffectsIssue, type PackAbsenceTypeEntry, type PackTypesReading, absenceTypesPort,
} from '../../../areas/time-off/ports';
import { br } from '../pack';
import { brAbsenceTypesDataset } from './datasets/absence-types';

const ERRORS = 'huvela.pack.br.time_off.errors';

// This is a pack starter, not an eSocial motive. Preserve the published dataset versions intact.
const COMPENSATORY: PackAbsenceTypeEntry = {
  code: 'br.compensatory', labelKey: 'huvela.time_off.handoffs.compensatory_type', category: 'compensatory',
  unit: 'hours', requestMode: 'approval', evidence: 'none', partialDays: true, openEnd: false,
  managerVisibility: 'category', protected: false, legalSource: null, officialCode: null,
  effects: { pay: 'paid', paidFraction: null, countsAsService: true },
};

function packTypes(on: LocalDate): PackTypesReading {
  const reading = readDataset(brAbsenceTypesDataset, on);
  if (reading.status === 'stale_dataset') return { status: 'stale_dataset', coverageUntil: reading.coverageUntil };
  if (reading.status === 'unsupported') return { status: 'unsupported' };
  const incomplete = brAbsenceTypesDataset.dataset.versions.find(version => version.version === reading.pin.version)?.incomplete ?? null;
  return { status: 'found', types: [...reading.content.types, COMPENSATORY], pin: reading.pin, incomplete };
}

function validateEffects(effects: DeclaredEffects, category: AbsenceCategory): readonly EffectsIssue[] {
  const issues: EffectsIssue[] = [];
  if (category === 'sickness' || category === 'work_accident') issues.push({ field: 'pay', i18nKey: `${ERRORS}.health_type_is_statutory` });
  if (effects.pay === 'fraction') {
    const fraction = Number(effects.paidFraction);
    if (!effects.paidFraction || !Number.isFinite(fraction) || fraction <= 0 || fraction >= 1) issues.push({ field: 'paidFraction', i18nKey: `${ERRORS}.fraction_between_zero_and_one` });
  }
  return issues;
}

const implementation: AbsenceTypesPort = { packTypes, validateEffects };

export const brAbsenceTypes = implementPort(br, absenceTypesPort, implementation, {
  level: 'partial',
  notes: ['huvela.pack.br.time_off.notes.motive_codes_incomplete'],
});
