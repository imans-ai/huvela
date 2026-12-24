/**
 * Ports declared by operation group `elements` of the `pay` area. Re-exported by the area's
 * `ports.ts`, the file Country Packs import.
 *
 * - `pay.elements`, a statutory port: whether the pack requires a Pay Element to be classified
 *   before a run that uses it can be approved, the pack's starter set (elements with
 *   classifications that always land `proposed`, "validate with whoever processes your payroll"),
 *   the Statutory Datasets a classification is checked against (Brazil: the natures of Tabela 03
 *   and the three incidence code lists) and the validation of a classification's pack part against
 *   them. A country whose pack implements none (every `generic` country) records elements without
 *   classification (`not_applicable`).
 */
import { definePort } from '../../../kernel/country';
import type { LocalDate } from '../../../kernel/time';
import type { ElementIssue, ElementShape } from './domain/elements';

export type { CalculationKind, ElementIssue, ElementKind, ElementShape, InputUnit } from './domain/elements';

/** The pack's part of a classification, keyed by field; the pack alone knows its shape. */
export type ClassificationData = Readonly<Record<string, unknown>>;

/** One element of a pack's starter set: an element of its own, or a classification of a core starter element. */
export interface StarterElement {
  readonly code: string;
  /** The element itself, when the pack adds it; `null` when it classifies a core starter element of the same code. */
  readonly element: (Omit<ElementShape, 'code' | 'names'> & { readonly labelKey: string }) | null;
  /** The classification it proposes; always stored `proposed`. */
  readonly classification: ClassificationData;
  /** The fields of the classification the pack leaves for a specialist (empty in the data, named here). */
  readonly needsSpecialist: readonly string[];
}

/** The content of each dataset the port names, resolved by the area on the classification's date. */
export type ClassificationTables = ReadonlyMap<string, unknown>;

export interface PayElementsPort {
  /** Whether a run that uses an element without an approved classification can be approved (Brazil: no). */
  classificationRequired(date: LocalDate): boolean;
  /** The pack's starter set on a date. */
  starterElements(date: LocalDate): readonly StarterElement[];
  /** The keys of the pack's Statutory Datasets a classification is checked against. */
  readonly datasets: readonly string[];
  /**
   * The issues of a classification's pack part for an element (empty when it is valid), checked
   * against the datasets in force on the date. Pure.
   */
  validateClassification(element: ElementShape, data: ClassificationData, date: LocalDate, tables: ClassificationTables): readonly ElementIssue[];
  /** The fields of a classification shown on lists, in order, with their copy keys. */
  readonly summaryFields: readonly { readonly field: string; readonly labelKey: string }[];
}

export const payElementsPort = definePort<PayElementsPort>({
  name: 'pay.elements',
  statutory: true,
  labelKey: 'huvela.pay.elements.ports.elements',
});
