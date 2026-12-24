/**
 * The personal data the `structure` kernel module holds, as Processing Registry declarations. Read
 * by the composition root.
 *
 * An employer is usually a company, but it may be a natural person: a household or rural employer
 * registered by CPF or CAEPF in Brazil, a sole trader elsewhere. Its name, tax identifier,
 * registration numbers and addresses are then personal data of that person, who is not a Person of
 * the people area, so there is no export or erase handler by Person id. The data is kept while the
 * Legal Entity exists and for the legal periods of the filings and records that name it (tax,
 * labour and social-security records); the privacy kernel resolves the retention code below with
 * the Country Pack's minima. The basis is the legal obligation to identify the employer in those
 * records. The attribute Timeline also names the Host User who recorded each row.
 */
import type { ProcessingDeclaration } from '../../db/schema/columns';
import type { OperationContext } from '../http';
import { establishment, establishmentAttributes, legalEntity, workLocation } from './schema';

export const privacy = [
  {
    activity: 'structure.employer',
    purposeKey: 'huvela.structure.privacy.employer',
    dataClasses: ['personal_identity', 'directory'],
    tables: [legalEntity, establishment, establishmentAttributes, workLocation],
    legalBasis: 'legal_obligation',
    retention: 'structure.employer',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
