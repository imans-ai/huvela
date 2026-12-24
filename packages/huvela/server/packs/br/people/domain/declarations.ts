/**
 * The Statutory Declaration fields of a Person in Brazil: race (`racaCor`) and the disability group
 * (`infoDeficiencia`) of S-2200, with the codes of the dataset `people.declaration-codes`, and what
 * a "prefer not to say" answer is sent as. Pure.
 */

/** The race code a "prefer not to say" answer maps to: `6`, "Não informado" (S-2200 `racaCor`). */
export const RACE_NOT_INFORMED = '6';

/**
 * From this admission date the layout refuses `6` ("não pode ser informado o valor [6]" when the
 * admission, the transfer or the start of the public post is on or after 2024-04-22, S-1.3
 * `racaCor` validation).
 */
export const RACE_NOT_INFORMED_REFUSED_FROM = '2024-04-22';

export type RaceAnswer = { readonly declined: true } | { readonly declined: false; readonly code: string };

/**
 * The official race code of an answer for a relationship admitted on a date. A declined answer is
 * the "not informed" code; for an admission on or after 2024-04-22 that code is refused by the
 * layout, so the answer is returned with `filingRefused`, for the filing area to stop and ask, and
 * never silently replaced by another code.
 */
// needs-validation: br.people.race-not-informed
export function raceCode(answer: RaceAnswer, admission: string): { readonly code: string; readonly filingRefused: boolean } {
  if (!answer.declined) return { code: answer.code, filingRefused: false };
  return { code: RACE_NOT_INFORMED, filingRefused: admission >= RACE_NOT_INFORMED_REFUSED_FROM };
}
