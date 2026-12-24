/**
 * Reference defaults of operation group `statements` of the `payroll` area, insert-only and never
 * overwriting the Organization's edits; item keys start with the group's name.
 *
 * - The document types Pay Statements are stored under (`payslip`, `thirteenth_statement`,
 *   `vacation_receipt`, `termination_statement`, `income_statement`, `payment_receipt`), as starter
 *   items of the documents kernel's document-type Catalog.
 * - `huvela.documents.manage` for the payroll analyst and the administrator (publishing
 *   statements needs it, since each statement becomes a Document the documents kernel stores under
 *   that code). The analyst's Grant still bounds which Persons and classes it reaches, as the
 *   Custodian's does for the assets area.
 */
import { extendReferenceProfile } from '../../../kernel/access';
import { catalogStarterItems } from '../../../kernel/catalog';
import { documentType } from '../../../kernel/documents';
import { type ModuleDefaults, defineDefaults } from '../../../kernel/seeding';
import { STATEMENT_KINDS } from '../results/schema';

const PUBLISHERS = ['huvela.documents.manage'];

const items = [
  ...catalogStarterItems(documentType, STATEMENT_KINDS.map(code => ({ code, labelKey: `huvela.payroll.statements.document_types.${code}` }))),
  extendReferenceProfile({ profile: 'payroll_analyst', version: 1, capabilities: PUBLISHERS }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: PUBLISHERS }),
].map(item => ({ ...item, key: `statements.${item.key}` }));

export const defaults: ModuleDefaults | null = defineDefaults(items);
