/**
 * The `br` Country Pack's implementation of the documents module's `documents.acceptanceLevels`
 * port (ADR 0011): written agreements the CLT requires are raised to the built-in simple electronic
 * signature, which MP 2.200-2/2001 art. 10 § 2 admits when the parties accept it as valid.
 * Registered from the documents
 * module's composition file. Not legal advice: every entry awaits specialist validation, and which
 * document classes are safe with the built-in signature at all is open and needs
 * specialist validation.
 */
import { type AcceptanceLevelsPort, type AcceptanceMinimum, acceptanceLevelsPort } from '../../../kernel/documents/ports';
import { implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';

const signature = (source: string): AcceptanceMinimum => ({ level: 'simple_signature', source, awaitingValidation: true });

/** Document types (codes of the document-type Catalog) whose agreement the law requires in writing. */
const MINIMA: Readonly<Record<string, AcceptanceMinimum>> = {
  // An alteration of the contract needs the employee's consent (CLT art. 468); kept as a signed amendment.
  contract_amendment: signature('CLT art. 468'),
  // A deduction outside the law needs the employee's prior written authorisation (CLT art. 462; TST Súmula 342).
  payroll_deduction_authorisation: signature('CLT art. 462; TST Súmula 342'),
  // An individual hour bank needs a written individual agreement (CLT art. 59 § 5).
  hour_bank_agreement: signature('CLT art. 59 § 5'),
  // Splitting vacation needs the employee's agreement (CLT art. 134 § 1).
  vacation_split_agreement: signature('CLT art. 134 § 1'),
  // The transport-voucher option or waiver is a written declaration (Lei 7.418/1985; Decreto 95.247/1987 art. 7; TST Súmula 460 puts the proof on the employer).
  transport_voucher_declaration: signature('Decreto 95.247/1987 art. 7; TST Súmula 460'),
};

const levels: AcceptanceLevelsPort = {
  minimumFor: typeCode => (Object.hasOwn(MINIMA, typeCode) ? MINIMA[typeCode] ?? null : null),
};

/** Minimum Acceptance Levels in Brazil, for every fact date. */
export const brAcceptanceLevels = implementPort(br, acceptanceLevelsPort, levels, {
  level: 'partial',
  notes: ['huvela.acceptance.ports.br_awaiting_validation'],
});
