/**
 * The official codes of a chain of relationships in Brazil (ADR 0014 item 5): the admission type of
 * the successor (S-2200 `tpAdmissao`, dataset `people.admission-types`) and the motive of the
 * predecessor's termination (Tabela 19, dataset `people.termination-motives`) that report a group
 * transfer or a succession without a termination of the contract. The chain rules and the filings
 * read them. Pure.
 *
 * - Group transfer: admission type 2 ("Transferência de empresa do mesmo grupo econômico...") and
 *   motive 11 ("Transferência de empregado para empresa do mesmo grupo empresarial...").
 * - Succession (merger, split, incorporation): admission type 4 ("Transferência por motivo de
 *   sucessão, incorporação, cisão ou fusão") and motive 13 ("... por motivo de sucessão (fusão,
 *   cisão ou incorporação) ...").
 * - The consortium (3 and 12) and the successor found inapt (7 and 43) are kept beside them, as
 *   the layout pairs them, for the specialist to place.
 *
 * The sequence of events of a transfer inside a group needs a specialist; the pairs below are the
 * documented reading.
 */
// needs-validation: br.people.transfer-codes

export type ChainCodeKind = 'group_transfer' | 'succession' | 'consortium' | 'inapt_successor';

export interface ChainCodes {
  /** S-2200 `tpAdmissao` of the successor relationship. */
  readonly admissionType: string;
  /** Tabela 19 motive of the predecessor's termination. */
  readonly terminationMotive: string;
}

export const CHAIN_CODES: Readonly<Record<ChainCodeKind, ChainCodes>> = {
  group_transfer: { admissionType: '2', terminationMotive: '11' },
  succession: { admissionType: '4', terminationMotive: '13' },
  consortium: { admissionType: '3', terminationMotive: '12' },
  inapt_successor: { admissionType: '7', terminationMotive: '43' },
};
