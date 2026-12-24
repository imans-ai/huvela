/**
 * Processing Registry declarations of operation group `requirements/documents` of the `people`
 * area. Spread into the area's `privacy.ts`.
 *
 * - `people.document_rules`: document type policies and requirements. They hold no personal data
 *   (types, classes, closed predicates, reasons an administrator wrote about a rule), so the
 *   declaration lists no Data Class and has nothing to export or erase.
 * - The Documents this area asks for are stored by the `documents` kernel under its own activity
 *   (`documents.document`), each with the Data Class and the retention rule of its type's policy
 *   (the upload guard hands the kernel the policy's rule when the uploader names none).
 */
import type { ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import { peopleDocumentRequirement, peopleDocumentTypePolicy } from './schema';

export const privacy = [
  {
    activity: 'people.document_rules',
    purposeKey: 'huvela.people.requirements_documents.privacy.document_rules',
    dataClasses: [],
    tables: [peopleDocumentTypePolicy, peopleDocumentRequirement],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
