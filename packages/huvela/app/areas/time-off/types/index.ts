/**
 * Operation group `types` of the `time-off` area, client side, re-exported by the area's client
 * entry. Never imports `server/`; the response types mirror `GET /api/huvela/ui/time-off/types`.
 *
 * - `useAbsenceTypes(legalEntityId, on?)`: the types a Legal Entity offers on a date, for the forms.
 * - `typeName(type, …)`: the name of a type or of an absence's type, from its copy key or labels.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaQuery } from '../../../kernel/screens';

export type AbsenceCategory
  = | 'vacation'
    | 'sickness'
    | 'work_accident'
    | 'parental'
    | 'bereavement'
    | 'family_care'
    | 'civic_duty'
    | 'study'
    | 'unpaid'
    | 'unjustified'
    | 'disciplinary_suspension'
    | 'contract_suspension'
    | 'compensatory'
    | 'other';

export type AbsenceUnit = 'calendar_days' | 'working_days' | 'hours';

export interface AbsenceTypeAttributes {
  readonly category: AbsenceCategory;
  readonly unit: AbsenceUnit;
  readonly requestMode: 'approval' | 'notification' | 'hr_only' | 'none';
  readonly evidence: 'none' | 'optional' | 'required';
  readonly evidenceDocumentType: string | null;
  readonly evidenceDeliveryDays: number | null;
  readonly partialDays: boolean;
  readonly openEnd: boolean;
  readonly managerVisibility: 'category' | 'dates_only';
  readonly protected: boolean;
}

export interface AbsenceTypeView {
  readonly code: string;
  readonly source: 'pack' | 'organization';
  readonly pack: string | null;
  readonly labelKey: string | null;
  readonly labels: Readonly<Record<string, string>>;
  readonly attributes: AbsenceTypeAttributes;
  readonly effects: { pay: 'paid' | 'unpaid' | 'fraction'; paidFraction: string | null; countsAsService: boolean } | null;
  readonly version: number;
  readonly legalSource: string | null;
  readonly officialCode: string | null;
  readonly incomplete: string | null;
  readonly active: boolean;
}

export interface AbsenceTypesView {
  readonly legalEntityId: string;
  readonly on: string;
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly packTypesUnavailable: boolean;
  readonly types: readonly AbsenceTypeView[];
}

/** A type as a screen names it: a pack type by its copy key, an Organization type by its labels. */
export interface TypeName {
  readonly code: string;
  readonly labelKey: string | null;
  readonly labels: Readonly<Record<string, string>>;
}

/** The types a Legal Entity offers on a date (default: today in its zone). */
export function useAbsenceTypes(legalEntityId: MaybeRefOrGetter<string>, on: MaybeRefOrGetter<string | null> = null, includeInactive = false): HuvelaQuery<AbsenceTypesView> {
  return useHuvelaQuery<AbsenceTypesView>('/api/huvela/ui/time-off/types', {
    enabled: () => !!toValue(legalEntityId),
    query: () => ({ legalEntityId: toValue(legalEntityId), ...(toValue(on) ? { on: toValue(on)! } : {}), ...(includeInactive ? { includeInactive: true } : {}) }),
    isEmpty: data => data.types.length === 0,
  });
}

/** The name of a type in the viewer's locale: the Organization's label, else the copy key, else the code. */
export function typeName(type: TypeName, locale: string, translate: (key: string) => string): string {
  const labels = Object.entries(type.labels).filter(([, text]) => text.trim() !== '');
  const exact = labels.find(([key]) => key.toLowerCase() === locale.toLowerCase());
  const language = labels.find(([key]) => key.split('-')[0]!.toLowerCase() === locale.split('-')[0]!.toLowerCase());
  const found = exact ?? language ?? labels[0];
  if (found) return found[1];
  return type.labelKey ? translate(type.labelKey) : type.code;
}
