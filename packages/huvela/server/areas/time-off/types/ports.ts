/**
 * Ports declared by operation group `types` of the `time-off` area (ADR 0032): the closed
 * vocabulary of an Absence Type and the Country Pack port that lists the types a pack ships.
 * Re-exported by the area's `ports.ts`, the file Country Packs import.
 *
 * - `ABSENCE_CATEGORIES`: the closed core category of every type. It drives labels, analytics and
 *   the visibility floor, never a legal effect.
 * - `absenceTypesPort` (`time-off.types`): the types a pack ships for a fact date, read from its
 *   Statutory Dataset (`time-off.absence-types`) with the pin; the `generic` pack answers starter
 *   types with declared effects and no statutory claim.
 * - `absenceTypeCatalog`: the Catalog Kind an Absence Type references (Official Items from the
 *   pack's dataset, Organization Items from the customer).
 */
import { defineCatalogKind } from '../../../kernel/catalog';
import { type DatasetPin, definePort } from '../../../kernel/country';
import type { LocalDate } from '../../../kernel/time';

/** The closed core categories. Business travel and remote work are not absences. */
export const ABSENCE_CATEGORIES = [
  'vacation',
  'sickness',
  'work_accident',
  'parental',
  'bereavement',
  'family_care',
  'civic_duty',
  'study',
  'unpaid',
  'unjustified',
  'disciplinary_suspension',
  'contract_suspension',
  'compensatory',
  'other',
] as const;
export type AbsenceCategory = (typeof ABSENCE_CATEGORIES)[number];

export { HEALTH_CATEGORIES } from './domain/visibility';

/** The one unit a type counts in; never converted into another implicitly. */
export const ABSENCE_UNITS = ['calendar_days', 'working_days', 'hours'] as const;
export type AbsenceUnit = (typeof ABSENCE_UNITS)[number];

/** How a worker asks for a type: approval, a notice, only HR records it, or nobody asks. */
export const REQUEST_MODES = ['approval', 'notification', 'hr_only', 'none'] as const;
export type RequestMode = (typeof REQUEST_MODES)[number];

export const EVIDENCE_RULES = ['none', 'optional', 'required'] as const;
export type EvidenceRule = (typeof EVIDENCE_RULES)[number];

/** What a line manager sees of a report's absence of the type: its category, or only the dates. */
export const MANAGER_VISIBILITIES = ['category', 'dates_only'] as const;
export type ManagerVisibility = (typeof MANAGER_VISIBILITIES)[number];

/** Where an Absence Type comes from: the Country Pack serving the Legal Entity, or the Organization. */
export const TYPE_SOURCES = ['pack', 'organization'] as const;
export type TypeSource = (typeof TYPE_SOURCES)[number];

/** Whether the days of an Organization type are paid (closed set). */
export const PAY_EFFECTS = ['paid', 'unpaid', 'fraction'] as const;
export type PayEffect = (typeof PAY_EFFECTS)[number];

/**
 * The effects an Organization type declares (and a `generic` starter type carries), validated by
 * the pack. A statutory type stores none: the pack answers its treatment. A JSON value.
 */
export type DeclaredEffects = {
  readonly pay: PayEffect;
  /** For `fraction`: the paid share as a decimal string (`0.5`). */
  readonly paidFraction: string | null;
  readonly countsAsService: boolean;
};

/** The attributes of a type, effective-dated for an Organization type. */
export interface AbsenceTypeAttributes {
  readonly category: AbsenceCategory;
  readonly unit: AbsenceUnit;
  readonly requestMode: RequestMode;
  readonly evidence: EvidenceRule;
  /** The Document Type the evidence is filed under, when evidence is asked. */
  readonly evidenceDocumentType: string | null;
  /** Days after the start by which the evidence is expected; a late delivery warns and never extinguishes the right. */
  readonly evidenceDeliveryDays: number | null;
  readonly partialDays: boolean;
  readonly openEnd: boolean;
  readonly managerVisibility: ManagerVisibility;
  /** A refusal or a Blackout Period may not deny it. */
  readonly protected: boolean;
}

/** One type of a pack's dataset `time-off.absence-types`. A `type`, so that it is a JSON value. */
export type PackAbsenceTypeEntry = {
  /** Stable code, unique in the pack (`br.sickness`); the Catalog code of its Official Item. */
  readonly code: string;
  /** Copy key of its name, in the pack's locale file. */
  readonly labelKey: string;
  readonly category: AbsenceCategory;
  readonly unit: AbsenceUnit;
  readonly requestMode: RequestMode;
  readonly evidence: EvidenceRule;
  readonly partialDays: boolean;
  readonly openEnd: boolean;
  readonly managerVisibility: ManagerVisibility;
  readonly protected: boolean;
  /** The legal source, as text (`CLT, art. 473, I`); `null` for a starter type with no statutory claim. */
  readonly legalSource: string | null;
  /**
   * The code of the official table the pack reports the leave under (eSocial Tabela 18 in Brazil),
   * `null` when none applies or when it could not be taken from the official table: never invented.
   */
  readonly officialCode: string | null;
  /** Effects of a starter type of the `generic` pack; `null` for a statutory type, whose treatment the pack answers. */
  readonly effects: DeclaredEffects | null;
};

/** The content of one version of a pack's dataset `time-off.absence-types`. */
export type PackAbsenceTypesContent = {
  readonly types: readonly PackAbsenceTypeEntry[];
};

/** The types a pack ships on a fact date, with the pin of the table they came from. */
export type PackTypesReading
  = | { readonly status: 'found'; readonly types: readonly PackAbsenceTypeEntry[]; readonly pin: DatasetPin | null; readonly incomplete: string | null }
    | { readonly status: 'stale_dataset'; readonly coverageUntil: LocalDate }
    | { readonly status: 'unsupported' };

/** A problem with declared effects, as a copy key and the field it is about. */
export interface EffectsIssue {
  readonly field: 'pay' | 'paidFraction' | 'countsAsService';
  readonly i18nKey: string;
}

/** The port `time-off.types`. */
export interface AbsenceTypesPort {
  /** The types the pack ships on a fact date. */
  packTypes(on: LocalDate): PackTypesReading;
  /** Checks the effects an Organization type declares; empty when they are acceptable. */
  validateEffects(effects: DeclaredEffects, category: AbsenceCategory): readonly EffectsIssue[];
}

export const absenceTypesPort = definePort<AbsenceTypesPort>({
  name: 'time-off.types',
  statutory: false,
  labelKey: 'huvela.time_off.types.ports.types',
});

/** The Statutory Dataset key of a pack's Absence Types (the same in every pack). */
export const ABSENCE_TYPES_DATASET = 'time-off.absence-types';

/**
 * The Catalog Kind an Absence Type references: Official Items from the pack's dataset, read through
 * a projection (the dataset keeps the area's own shape), Organization Items from the customer.
 * Organization codes cannot hold a dot, so they never clash with a pack's `br.*` codes.
 */
export const absenceTypeCatalog = defineCatalogKind<PackAbsenceTypesContent>({
  key: 'time-off.absence_type',
  labelKey: 'huvela.time_off.types.catalog_kind',
  dataset: ABSENCE_TYPES_DATASET,
  project: content => ({ mappingRequired: false, items: content.types.map(type => ({ code: type.code, labelKey: type.labelKey })) }),
});
