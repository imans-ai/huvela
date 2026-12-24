/**
 * The Brazil Country Pack's implementations of the `pay` area's pack ports, one file per port,
 * registered from the area's composition parts.
 *
 * The Statutory Datasets a Pay Element Classification is checked against: the natures of eSocial
 * Tabela 03 (`pay.element-natures`) and the incidence code lists for social security, income tax
 * and FGTS. `brPayDatasets` is what the `pay` area's composition registers.
 */
import type { StatutoryDataset } from '../../../kernel/country/ports';
import { brElementNatures } from './datasets/element-natures';
import { brFgtsIncidences } from './datasets/fgts-incidences';
import { brIncomeTaxIncidences } from './datasets/income-tax-incidences';
import { brSocialSecurityIncidences } from './datasets/social-security-incidences';

export * from './elements';
export * from './statutory';
export * from './adjustment';
export * from './floor';
export * from './payment';
export * from './records';

export { brElementNatures, brFgtsIncidences, brIncomeTaxIncidences, brSocialSecurityIncidences };
export { brMinimumWage } from './datasets/minimum-wage';
export type { MinimumWageContent } from './datasets/minimum-wage';
export { codeOn, inForce } from './domain/tables';
export type { ElementNature, ElementNaturesContent, IncidenceCode, IncidenceCodesContent } from './domain/tables';
export { BR_PAY_NEEDS_VALIDATION } from './needs-validation';

export const brPayDatasets: StatutoryDataset[] = [brElementNatures, brSocialSecurityIncidences, brIncomeTaxIncidences, brFgtsIncidences];
