/**
 * The shapes of the `br` pack's pay datasets, as the eSocial layouts S-1.3 publish them (Anexo I,
 * "Tabelas", and the field domains of S-1010, Tabela de Rubricas), and how a code is looked up on a
 * fact date. Pure.
 *
 * A Pay Element Classification names a nature of Tabela 03 and one incidence code per tax: social
 * security (`codIncCP`), income tax (`codIncIRRF`, Tabela 21) and FGTS (`codIncFGTS`). Codes and
 * descriptions are kept exactly as published; dates are written `YYYY-MM-DD`, the end `null` where
 * the table shows none. Every row names the publication it comes from in `source`.
 */

/** Tabela 03, Natureza das Rubricas da Folha de Pagamento: one row per code and period. */
export type ElementNature = {
  readonly code: string;
  readonly name: string;
  readonly description: string;
  readonly validFrom: string;
  readonly validTo: string | null;
  /** The column "{codIncCP} EM S-1010 = [15, 16]": whether a rubric of this nature may use the insured-only social security codes 15 and 16. */
  readonly insuredOnlyIncidence: boolean;
  readonly source: string;
};

export type ElementNaturesContent = {
  readonly table: string;
  readonly rows: readonly ElementNature[];
};

/**
 * An incidence code. `group` is the heading the layout lists it under, `null` for a code listed
 * before any heading. The field domains of S-1010 carry no dates: their codes have `validFrom` and
 * `validTo` `null` and are in force for the whole dataset version.
 */
export type IncidenceCode = {
  readonly code: string;
  readonly group: string | null;
  readonly description: string;
  readonly validFrom: string | null;
  readonly validTo: string | null;
  /** Whether the layout requires the rubric to reference a proceeding (S-1070) to use the code. */
  readonly requiresProceeding: boolean;
  readonly source: string;
};

export type IncidenceCodesContent = {
  /** The S-1010 field the codes fill. */
  readonly field: string;
  readonly rows: readonly IncidenceCode[];
  /** The field's validation rules, as published. */
  readonly validation: readonly string[];
};

type Dated = { readonly validFrom: string | null; readonly validTo: string | null };

/** Whether a row is in force on a fact date (`YYYY-MM-DD` compares as text); an undated row always is. */
export function inForce(row: Dated, on: string): boolean {
  return (row.validFrom === null || row.validFrom <= on) && (row.validTo === null || on <= row.validTo);
}

/** The row of a code in force on a fact date, or `undefined` when the table has none then. */
export function codeOn<T extends Dated & { readonly code: string }>(content: { readonly rows: readonly T[] }, code: string, on: string): T | undefined {
  return content.rows.find(row => row.code === code && inForce(row, on));
}
