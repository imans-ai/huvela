/**
 * The shapes of the `br` pack's people datasets, as published in the eSocial layouts S-1.3 (Anexo
 * I, "Tabelas", and the field domains of S-2200), and the one rule every table row shares: a row
 * is in force on a fact date between its start and its end, both inclusive. Pure.
 *
 * Codes and descriptions are kept exactly as published; dates are written `YYYY-MM-DD`, the end
 * `null` where the table shows none.
 */

/** A dated row of an official table. */
export type DatedRow = {
  readonly code: string;
  readonly description: string;
  readonly validFrom: string;
  readonly validTo: string | null;
};

/** Tabela 01, Categorias de Trabalhadores: the rows, and which admission event each code may use (REGRA_COMPATIB_CATEG_EVENTO). */
export type WorkerCategoriesContent = {
  readonly table: string;
  readonly rows: readonly (DatedRow & { readonly group: string })[];
  readonly admissionEvents: { readonly 'S-2200': readonly string[]; readonly 'S-2300': readonly string[] };
};

/** Tabela 07, Tipos de Dependente. */
export type DependantRelationsContent = {
  readonly table: string;
  readonly rows: readonly DatedRow[];
};

/** Tabela 19, Motivos de Desligamento; `categories` is the column "CÓD. CATEG." as published. */
export type TerminationMotivesContent = {
  readonly table: string;
  readonly rows: readonly (DatedRow & { readonly categories: string })[];
};

/** A field domain of a layout: its values as published. */
export type FieldDomainContent = {
  readonly field: string;
  readonly rows: readonly { readonly code: string; readonly description: string }[];
};

/** The Statutory Declaration fields of S-2200: race (`racaCor`) and the disability group (`infoDeficiencia`). */
export type DeclarationCodesContent = {
  readonly racaCor: {
    readonly description: string;
    readonly values: readonly { readonly code: string; readonly description: string }[];
    readonly validation: string;
  };
  readonly infoDeficiencia: {
    readonly fields: readonly { readonly field: string; readonly description: string }[];
    readonly values: readonly { readonly code: string; readonly description: string }[];
  };
};

/** Whether a dated row is in force on a fact date (`YYYY-MM-DD` compares as text). */
export function rowInForce(row: { readonly validFrom: string; readonly validTo: string | null }, on: string): boolean {
  return row.validFrom <= on && (row.validTo === null || on <= row.validTo);
}
