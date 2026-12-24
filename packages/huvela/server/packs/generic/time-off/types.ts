/**
 * The `generic` Country Pack's implementation of the `time-off.types` port: one starter type for
 * each common core category, with effects any company would declare and no statutory claim (no
 * legal source, no official code, no dataset pin, so the screens say "records and your own policies
 * only"). An Organization type's effects are accepted as declared, a paid fraction between 0 and 1.
 * Registered from the `time-off` area's `types` composition part.
 */
import { implementPort } from '../../../kernel/country/ports';
import {
  type AbsenceCategory, type AbsenceTypesPort, type DeclaredEffects, type EffectsIssue, type PackAbsenceTypeEntry, type PackTypesReading, absenceTypesPort,
} from '../../../areas/time-off/ports';
import { generic } from '../pack';

const PAID: DeclaredEffects = { pay: 'paid', paidFraction: null, countsAsService: true };
const UNPAID: DeclaredEffects = { pay: 'unpaid', paidFraction: null, countsAsService: false };

const starter = (name: string, category: AbsenceCategory, overrides: Partial<PackAbsenceTypeEntry> = {}): PackAbsenceTypeEntry => ({
  code: `generic.${name}`,
  labelKey: `huvela.pack.generic.time_off.types.${name}`,
  category,
  unit: 'calendar_days',
  requestMode: 'approval',
  evidence: 'none',
  partialDays: false,
  openEnd: false,
  managerVisibility: 'category',
  protected: false,
  legalSource: null,
  officialCode: null,
  effects: PAID,
  ...overrides,
});

const STARTER_TYPES: readonly PackAbsenceTypeEntry[] = [
  starter('annual_leave', 'vacation', { unit: 'working_days', partialDays: true }),
  starter('sickness', 'sickness', { requestMode: 'notification', evidence: 'optional', openEnd: true, managerVisibility: 'dates_only', protected: true }),
  starter('parental', 'parental', { requestMode: 'notification', evidence: 'optional', managerVisibility: 'dates_only', protected: true }),
  starter('bereavement', 'bereavement', { requestMode: 'notification', managerVisibility: 'dates_only', protected: true }),
  starter('family_care', 'family_care', { requestMode: 'notification', partialDays: true, managerVisibility: 'dates_only' }),
  starter('civic_duty', 'civic_duty', { requestMode: 'notification', evidence: 'optional', protected: true }),
  starter('unpaid_leave', 'unpaid', { requestMode: 'hr_only', openEnd: true, effects: UNPAID }),
  starter('unjustified', 'unjustified', { requestMode: 'hr_only', partialDays: true, effects: UNPAID }),
  starter('compensatory', 'compensatory', { labelKey: 'huvela.time_off.handoffs.compensatory_type', unit: 'hours', partialDays: true }),
  starter('other', 'other', { partialDays: true }),
];

function packTypes(): PackTypesReading {
  return { status: 'found', types: STARTER_TYPES, pin: null, incomplete: null };
}

function validateEffects(effects: DeclaredEffects): readonly EffectsIssue[] {
  if (effects.pay !== 'fraction') return [];
  const fraction = Number(effects.paidFraction);
  if (effects.paidFraction && Number.isFinite(fraction) && fraction > 0 && fraction < 1) return [];
  return [{ field: 'paidFraction', i18nKey: 'huvela.pack.generic.time_off.errors.fraction_between_zero_and_one' }];
}

const implementation: AbsenceTypesPort = { packTypes, validateEffects };

export const genericAbsenceTypes = implementPort(generic, absenceTypesPort, implementation, {
  level: 'partial',
  notes: ['huvela.pack.generic.time_off.notes.records_only'],
});
