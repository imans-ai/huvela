/**
 * Which `pay.records` answers for a Legal Entity's country on a date: the pack's descriptions, or,
 * for a country whose pack implements none (every `generic` country), none at all: the records are
 * kept with an empty pack part ("records only"). Read by the `tax` and `employer` groups.
 */
import { HuvelaError } from '../../../kernel/errors';
import { packFor, portFor } from '../../../kernel/country';
import type { LocalDate } from '../../../kernel/time';
import { type PayRecordsPort, payRecordsPort } from './ports';

export interface ServingRecords {
  readonly port: PayRecordsPort | null;
  /** The pack whose part is stored, or `null` records only. */
  readonly packCode: string | null;
}

export function recordsFor(country: string, date: LocalDate): ServingRecords {
  try {
    return { port: portFor({ country }, payRecordsPort, date), packCode: packFor({ country }).code };
  }
  catch (error) {
    if (error instanceof HuvelaError && error.code === 'unsupported') return { port: null, packCode: null };
    throw error;
  }
}
