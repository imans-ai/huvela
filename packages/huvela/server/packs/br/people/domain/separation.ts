/**
 * The Separation Class of each official termination motive of eSocial Tabela 19 (dataset
 * `people.termination-motives`), and the motive the pack gives each starter termination reason.
 * Pure.
 *
 * The classes follow who ended the contract and why, as turnover reads it: the worker's own
 * decision (resignation, the early end of a term by the worker, the worker's interest of arts. 394
 * and 483 § 1) is voluntary; the employer's (dismissal with or without cause, the early end of a
 * term by the employer, the closure of the business, force majeure, an apprentice's dismissal, the
 * indirect termination caused by the employer's fault) is involuntary; the agreement of art. 484-A
 * is mutual; the end of a fixed term or of an office is end of term; every retirement is
 * retirement; the employee's death is death. Transfers that keep the contract (11, 12, 13, 43),
 * public-service and military motives, and technical motives (a change of CPF, a contract grouping)
 * are other: a chain is never an exit anyway. Not legal advice.
 */
import type { SeparationClass } from '../../../../areas/people';

// needs-validation: br.people.separation-classes
export const MOTIVE_CLASSES: Readonly<Record<string, SeparationClass>> = {
  '01': 'involuntary',
  '02': 'involuntary',
  '03': 'involuntary',
  '04': 'voluntary',
  '05': 'other',
  '06': 'end_of_term',
  '07': 'voluntary',
  '08': 'voluntary',
  '09': 'voluntary',
  '10': 'death',
  '11': 'other',
  '12': 'other',
  '13': 'other',
  '14': 'involuntary',
  '15': 'involuntary',
  '16': 'other',
  '17': 'involuntary',
  '18': 'retirement',
  '19': 'retirement',
  '20': 'retirement',
  '21': 'other',
  '22': 'other',
  '23': 'other',
  '24': 'other',
  '25': 'other',
  '26': 'involuntary',
  '27': 'involuntary',
  '28': 'other',
  '29': 'other',
  '30': 'other',
  '31': 'other',
  '32': 'other',
  '33': 'mutual',
  '34': 'other',
  '35': 'end_of_term',
  '36': 'other',
  '37': 'other',
  '38': 'retirement',
  '39': 'retirement',
  '40': 'end_of_term',
  '41': 'involuntary',
  '42': 'involuntary',
  '43': 'other',
  '44': 'other',
  '45': 'other',
  '46': 'other',
  '47': 'involuntary',
  '48': 'involuntary',
  '49': 'involuntary',
};

/** The official motive of each starter termination reason of the `people.movement_reason` Catalog. */
export const REASON_MOTIVES: Readonly<Record<string, string>> = {
  dismissal_for_cause: '01',
  dismissal_without_cause: '02',
  end_of_term: '06',
  resignation: '07',
  death: '10',
  group_transfer: '11',
  mutual_agreement: '33',
  retirement: '38',
};

/** The motive of a termination: the one it records, else the one its reason names; `null` for neither. */
export function motiveOf(input: { readonly motive?: string | null; readonly reasonCode: string | null }): string | null {
  if (input.motive) return input.motive;
  return input.reasonCode === null ? null : REASON_MOTIVES[input.reasonCode] ?? null;
}
