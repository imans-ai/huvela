/**
 * Ports declared by operation group `requirements/documents` of the `people` area. Re-exported by
 * the area's `ports.ts`, the file Country Packs import.
 *
 * The `people.requirements` Country Pack port, declared here in full for both requirements groups:
 *
 * - `documentTypes`: the document types the pack knows, each with its policy defaults (subject,
 *   Data Class, retention, expiry and lead time, Acceptance level, who uploads, who reads, the
 *   field group it evidences). The Organization's saved policy overrides a default.
 * - `forbiddenTypes`: types the country's law forbids asking for; refused at upload and when a
 *   requirement names them.
 * - `justificationTypes`: types that may be asked for only with a recorded reason tied to the Job
 *   (in Brazil, a criminal record certificate).
 * - `requirements`: the pack's document requirements; the Organization cannot drop one, only mark
 *   it "held outside Huvela" with a reason.
 * - `completeness`: the fields required per purpose, kind and Worker Category.
 *
 * No functions: the port is declarative. The `generic` implementation (`server/packs/generic/
 * people/requirements.ts`) serves every pack that has none, and completeness reports that as a
 * finding; the Brazilian set is in the `br` pack.
 */
import { definePort } from '../../../../kernel/country';
import type { CompletenessRequirement } from '../completeness/domain/completeness';
import type { DocumentPolicy, PackRequirement } from './domain/rules';

export { DOCUMENT_SUBJECTS, PREDICATE_KINDS, READERS, REQUIREMENT_SOURCES, SEVERITIES, TRIGGER_KINDS, UPLOADERS } from './domain/rules';
export type {
  DocumentPolicy, DocumentSubjectKind, PackRequirement, Predicate, PredicateKind, Reader, RequirementSource, Severity, Trigger, TriggerKind, Uploader,
} from './domain/rules';
export { COMPLETENESS_FIELDS } from '../completeness/domain/completeness';
export type { CompletenessField, CompletenessRequirement } from '../completeness/domain/completeness';

/** A document type the pack knows, with its policy defaults. */
export interface DocumentTypeDefault extends DocumentPolicy {
  /** The copy key of the type's name. */
  readonly labelKey: string;
}

/** A type the pack forbids, or allows only with a justification, and the rule it comes from. */
export interface RestrictedType {
  readonly type: string;
  readonly labelKey: string;
  /** The law or rule it comes from. */
  readonly source: string;
  /** Not yet validated by a specialist. */
  readonly awaitingValidation: boolean;
}

export interface PeopleRequirementsPort {
  /** The version of the pack's own lists, pinned by what reads them. */
  readonly version: string;
  readonly documentTypes: readonly DocumentTypeDefault[];
  readonly forbiddenTypes: readonly RestrictedType[];
  readonly justificationTypes: readonly RestrictedType[];
  readonly requirements: readonly PackRequirement[];
  readonly completeness: readonly CompletenessRequirement[];
}

export const peopleRequirementsPort = definePort<PeopleRequirementsPort>({
  name: 'people.requirements',
  statutory: false,
  labelKey: 'huvela.people.requirements_documents.ports.requirements',
});
