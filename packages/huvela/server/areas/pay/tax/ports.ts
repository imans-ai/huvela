/**
 * Ports declared by operation group `tax` of the `pay` area (the schemas of
 * `pay.statutory`). Re-exported by the area's `ports.ts`, the file Country Packs import.
 *
 * - `pay.records`, a statutory port: how the pack types the part of a Tax Profile, of each kind of
 *   Pay Declaration, of Employer Pay Settings (per Legal Entity and per Establishment) and of a Tax
 *   Allocation. Each is a description of fields; the area checks a proposed part against it
 *   (`checkPart`), so a pack declares data and never runs I/O. A country whose pack implements
 *   none has empty descriptions and keeps its records with an empty part. The `employer` group
 *   reads the same port.
 *
 * Declared as its own port rather than as more members of `pay.statutory`, so that a pack may serve
 * one without the other; both belong to the pay statutory rules.
 */
import { definePort } from '../../../kernel/country';
import type { LocalDate } from '../../../kernel/time';
import type { RecordDescription } from './domain/records';

export type { RecordDescription, RecordField, RecordIssue, RecordKind } from './domain/records';

export interface PayRecordsPort {
  /** The Tax Profile's part on a date. */
  taxProfile(date: LocalDate): RecordDescription;
  /** Every kind of Pay Declaration on a date. */
  declarations(date: LocalDate): readonly RecordDescription[];
  /** Employer Pay Settings of a Legal Entity and of an Establishment. */
  employer(scope: 'legal_entity' | 'establishment', date: LocalDate): RecordDescription;
  /**
   * The kinds of Tax Allocation (Brazil: the "tipo de lotação"): a closed list, or, while the
   * pack's list is not shipped, an empty list and the pattern every kind must match.
   */
  readonly allocationKinds: readonly string[];
  readonly allocationKindPattern?: string;
  taxAllocation(date: LocalDate): RecordDescription;
}

export const payRecordsPort = definePort<PayRecordsPort>({
  name: 'pay.records',
  statutory: true,
  labelKey: 'huvela.pay.tax.ports.records',
});
