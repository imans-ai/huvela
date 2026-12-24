/**
 * What the Country Pack serving a Legal Entity says about privacy: the legal minimum of a retention
 * rule and the article of a legal basis, on a date. A pack without the dataset, a date it does not
 * cover, or a rule it does not list all mean "no minimum known": the record is retained.
 */
import { type CountryHolder, type DatasetPin, dataset } from '../country';
import type { LocalDate } from '../time';
import type { RetentionMinimum } from './domain/retention';
import { LEGAL_BASES_DATASET, type LegalBasesContent, type LegalBasisEntry, RETENTION_MINIMA_DATASET, type RetentionMinimaContent, type RetentionMinimumEntry } from './ports';

export interface MinimumFound {
  readonly minimum: RetentionMinimum;
  readonly entry: RetentionMinimumEntry;
  readonly pin: DatasetPin;
}

/** The legal minimum of `retention` for a Legal Entity on `on`, or `null` (retain). */
export function legalMinimum(entity: CountryHolder, retention: string, on: LocalDate): MinimumFound | null {
  const found = dataset<RetentionMinimaContent>(entity, RETENTION_MINIMA_DATASET, on);
  if (found.status !== 'found') return null;
  const entry = Object.hasOwn(found.content, retention) ? found.content[retention] : undefined;
  if (!entry) return null;
  return { minimum: { months: entry.months, awaitingValidation: entry.awaitingValidation, defaultMonths: entry.defaultMonths ?? null }, entry, pin: found.pin };
}

/** Where the Legal Entity's law states a legal basis, or `null`. */
export function legalBasisArticle(entity: CountryHolder, basis: string, on: LocalDate): LegalBasisEntry | null {
  const found = dataset<LegalBasesContent>(entity, LEGAL_BASES_DATASET, on);
  if (found.status !== 'found') return null;
  return (Object.hasOwn(found.content, basis) ? found.content[basis] : undefined) ?? null;
}
