/**
 * The `br` Country Pack (Brazil): the pack, and its port implementations and Statutory Datasets in
 * one sub-folder per module (ADR 0005, ADR 0010). It imports only `ports.ts` of modules and the
 * pure kernel modules. Each module's composition file registers what is in its own sub-folder.
 *
 * - `country/`: the identifier port (CNPJ, alphanumeric included; CPF; CAEPF; CNO).
 * - `people/`: the `people.identity` and `people.relationship` ports with eSocial Tabelas 01, 07
 *   and 19 and the S-2200 field domains, and the chain codes.
 * - `org/`: the `org.attributes` port with the CBO.
 * - `needs-validation.ts`: what a specialist must confirm about the people and org parts.
 */
export { br } from './pack';
export { brIdentifiers } from './country/identifiers';
export { BR_NEEDS_VALIDATION } from './needs-validation';
export type { NeedsValidation } from './needs-validation';
