/**
 * Identifiers (ADR 0014 item 2), as pure rules: which schemes are unique and primary once the
 * Organization's choice is applied, where a new value lands among the rows already held, and
 * whether a row is in force on a date. Normalisation and validation belong to the Country Pack's
 * scheme; this file only decides what they mean.
 */
import { LocalDate } from '../../../../../kernel/time';

/** A scheme as the pack declares it, with the flags the rules read. */
export interface SchemeFlags {
  readonly code: string;
  readonly unique: boolean;
  readonly primary: boolean;
}

/**
 * The schemes with the Organization's choice applied. Where the pack lets the Organization choose
 * (the `generic` pack's free-text schemes), the chosen scheme becomes the one primary and unique
 * scheme and the others are neither; elsewhere the pack's flags stand and the choice is ignored.
 */
export function effectiveSchemes<S extends SchemeFlags>(
  schemes: readonly S[],
  options: { readonly organizationChoosesPrimary: boolean; readonly chosenPrimary: string | null },
): S[] {
  if (!options.organizationChoosesPrimary) return [...schemes];
  return schemes.map(scheme => ({ ...scheme, unique: scheme.code === options.chosenPrimary, primary: scheme.code === options.chosenPrimary }));
}

/** A row already holding the same scheme, issuing country and normalised value. */
export interface HeldIdentifier {
  readonly identifierId: string;
  readonly personId: string;
}

/**
 * Where a new value lands:
 * - `new`: nobody holds it, or the scheme is not unique and this Person does not hold it yet;
 * - `already_held`: this Person already holds it (one row per scheme and value);
 * - `conflict`: the scheme is unique and another Person holds it, verified or not. A conflict is
 *   shown for review and nothing is written.
 */
export type IdentifierPlacement
  = | { readonly kind: 'new' }
    | { readonly kind: 'already_held'; readonly identifierId: string }
    | { readonly kind: 'conflict'; readonly personId: string; readonly identifierId: string };

export function placeIdentifier(input: { readonly personId: string; readonly unique: boolean; readonly held: readonly HeldIdentifier[] }): IdentifierPlacement {
  const own = input.held.find(row => row.personId === input.personId);
  if (own) return { kind: 'already_held', identifierId: own.identifierId };
  const other = input.held.find(row => row.personId !== input.personId);
  if (input.unique && other) return { kind: 'conflict', personId: other.personId, identifierId: other.identifierId };
  return { kind: 'new' };
}

/** Whether an identifier is in force on a date: `not_yet` before its validity, `ended` after it. */
export type IdentifierValidity = 'valid' | 'not_yet' | 'ended';

export function validityOn(row: { readonly validFrom: LocalDate | null; readonly validTo: LocalDate | null }, on: LocalDate): IdentifierValidity {
  if (row.validFrom !== null && LocalDate.compare(on, row.validFrom) < 0) return 'not_yet';
  if (row.validTo !== null && LocalDate.compare(on, row.validTo) > 0) return 'ended';
  return 'valid';
}

/** Whether a validity interval is well formed: the last day is not before the first. */
export function validInterval(validFrom: LocalDate | null, validTo: LocalDate | null): boolean {
  return validFrom === null || validTo === null || LocalDate.compare(validFrom, validTo) <= 0;
}
