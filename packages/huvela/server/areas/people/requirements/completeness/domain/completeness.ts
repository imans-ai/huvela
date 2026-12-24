/**
 * Record Completeness as pure rules: one computed answer to "what is missing for this purpose",
 * never stored.
 *
 * - A finding is `{ requirement, status, severity, source, blocks, fix }`: the requirement it is
 *   about (a document requirement, a field the pack requires, or a capability the pack lacks), its
 *   status (`missing`, `invalid`, `unverified`, `expiring`), whether it blocks the purpose or only
 *   warns, where the rule comes from, what it blocks and how to fix it.
 * - `documentFindings`: from the state of each document requirement. Missing, invalid and
 *   unverified documents take the requirement's severity; expiring ones only warn; satisfied and
 *   held-outside ones give nothing.
 * - `fieldFindings`: from the fields the pack requires per Worker Category and purpose
 *   (`COMPLETENESS_FIELDS`, a closed list); a field code Huvela cannot check is itself a finding.
 * - `capabilityFinding`: a pack that does not implement `people.requirements` is reported, never
 *   hidden: the `generic` rules served instead and nothing statutory was checked.
 * - `blocking`: the findings that refuse a purpose.
 */
import type { RelationshipKind } from '../../../relationships/core/domain/traits';
import type { RequirementSource, RequirementState, Severity } from '../../documents/domain/rules';

/** The purposes this area answers itself; other areas register theirs (`payroll`, `filing:<obligation>`). */
export const BUILT_IN_PURPOSES = ['confirmation'] as const;

/** The fields a pack may require for a purpose: a closed list, each checked by this area. */
export const COMPLETENESS_FIELDS = ['legal_name', 'start_date', 'birth_date', 'nationality', 'primary_identifier', 'work_setting', 'assignment', 'reporting_line'] as const;
export type CompletenessField = (typeof COMPLETENESS_FIELDS)[number];

export const isCompletenessField = (value: string): value is CompletenessField => (COMPLETENESS_FIELDS as readonly string[]).includes(value);

/** What a finding says is wrong. */
export const FINDING_STATUSES = ['missing', 'invalid', 'unverified', 'expiring'] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

/** How the person or HR fixes a finding. */
export const FIX_KINDS = ['request_document', 'review_document', 'renew_document', 'edit_record', 'configure_pack'] as const;
export type FixKind = (typeof FIX_KINDS)[number];

/** Where the rule of a finding comes from: the pack, the Organization, or the area itself (a capability). */
export type FindingSource = RequirementSource | 'area';

export interface CompletenessFinding {
  readonly relationshipId: string;
  readonly requirement: {
    /** `document:<requirement key>`, `field:<pack key>` or `capability:people.requirements`. */
    readonly key: string;
    readonly labelKey: string;
    /** The document type, for a document requirement. */
    readonly documentType: string | null;
    /** The field, for a field requirement. */
    readonly field: string | null;
  };
  readonly status: FindingStatus;
  readonly severity: Severity;
  readonly source: FindingSource;
  /** The purpose it weighs on. */
  readonly blocks: string;
  readonly fix: { readonly kind: FixKind; readonly labelKey: string };
}

/** A field the pack requires for a purpose. */
export interface CompletenessRequirement {
  /** Stable within the pack: `legal_name`. */
  readonly key: string;
  readonly purpose: string;
  /** The Worker Categories it applies to; `null`: every category. */
  readonly categories: readonly string[] | null;
  /** The kinds it applies to; `null`: every kind. */
  readonly kinds: readonly RelationshipKind[] | null;
  /** One of `COMPLETENESS_FIELDS`; anything else is reported as a finding Huvela cannot check. */
  readonly field: string;
  readonly severity: Severity;
  readonly labelKey: string;
}

/** A document requirement's state for one relationship, as the documents group evaluates it. */
export interface DocumentRequirementState {
  readonly key: string;
  readonly type: string;
  readonly labelKey: string;
  readonly source: RequirementSource;
  readonly severity: Severity;
  readonly state: RequirementState;
}

const KEY = 'huvela.people.requirements_completeness';

function documentStatus(state: RequirementState): FindingStatus | null {
  switch (state) {
    case 'missing':
    case 'invalid':
    case 'unverified':
    case 'expiring':
      return state;
    default:
      return null;
  }
}

const FIX_OF: Readonly<Record<FindingStatus, FixKind>> = {
  missing: 'request_document',
  invalid: 'renew_document',
  unverified: 'review_document',
  expiring: 'renew_document',
};

/** The findings of a relationship's document requirements for a purpose. */
export function documentFindings(relationshipId: string, purpose: string, states: readonly DocumentRequirementState[]): CompletenessFinding[] {
  const findings: CompletenessFinding[] = [];
  for (const item of states) {
    const status = documentStatus(item.state);
    if (status === null) continue;
    const fix = FIX_OF[status];
    findings.push({
      relationshipId,
      requirement: { key: `document:${item.key}`, labelKey: item.labelKey, documentType: item.type, field: null },
      status,
      severity: status === 'expiring' ? 'warn' : item.severity,
      source: item.source,
      blocks: purpose,
      fix: { kind: fix, labelKey: `${KEY}.fixes.${fix}` },
    });
  }
  return findings;
}

/** What the field checks read about a relationship: whether each field holds a value (`null`: cannot be told). */
export type FieldPresence = Readonly<Partial<Record<CompletenessField, boolean | null>>>;

/** Whether a pack field requirement applies to a relationship of this kind and category. */
export const fieldApplies = (requirement: CompletenessRequirement, purpose: string, subject: { readonly kind: RelationshipKind; readonly category: string }): boolean =>
  requirement.purpose === purpose
  && (requirement.kinds === null || requirement.kinds.includes(subject.kind))
  && (requirement.categories === null || requirement.categories.includes(subject.category));

/**
 * The findings of the pack's field requirements for a purpose: a field without a value is
 * `missing`, one that cannot be told yet is `unverified`, a field code Huvela does not know is
 * `unverified` with the fix "configure the pack" (never hidden).
 */
export function fieldFindings(
  relationshipId: string,
  purpose: string,
  requirements: readonly CompletenessRequirement[],
  subject: { readonly kind: RelationshipKind; readonly category: string },
  presence: FieldPresence,
  pack: string,
): CompletenessFinding[] {
  const findings: CompletenessFinding[] = [];
  for (const requirement of requirements) {
    if (!fieldApplies(requirement, purpose, subject)) continue;
    const base = { relationshipId, requirement: { key: `field:${pack}:${requirement.key}`, labelKey: requirement.labelKey, documentType: null, field: requirement.field }, source: 'pack' as const, blocks: purpose };
    if (!isCompletenessField(requirement.field)) {
      findings.push({ ...base, status: 'unverified', severity: 'warn', fix: { kind: 'configure_pack', labelKey: `${KEY}.fixes.field_unsupported` } });
      continue;
    }
    const present = presence[requirement.field];
    if (present === true) continue;
    findings.push({
      ...base,
      status: present === false ? 'missing' : 'unverified',
      severity: present === false ? requirement.severity : 'warn',
      fix: { kind: 'edit_record', labelKey: `${KEY}.fixes.edit_record` },
    });
  }
  return findings;
}

/** The finding that says the pack serving the relationship has no `people.requirements` of its own. */
export function capabilityFinding(relationshipId: string, purpose: string, pack: string): CompletenessFinding {
  return {
    relationshipId,
    requirement: { key: 'capability:people.requirements', labelKey: `${KEY}.capability.records_only`, documentType: null, field: pack },
    status: 'unverified',
    severity: 'warn',
    source: 'area',
    blocks: purpose,
    fix: { kind: 'configure_pack', labelKey: `${KEY}.fixes.records_only` },
  };
}

/** The finding for a purpose nobody registered: reported, never answered as complete. */
export function unsupportedPurposeFinding(relationshipId: string, purpose: string): CompletenessFinding {
  return {
    relationshipId,
    requirement: { key: `capability:purpose:${purpose}`, labelKey: `${KEY}.capability.purpose_unsupported`, documentType: null, field: null },
    status: 'unverified',
    severity: 'warn',
    source: 'area',
    blocks: purpose,
    fix: { kind: 'configure_pack', labelKey: `${KEY}.fixes.purpose_unsupported` },
  };
}

/** The findings that refuse the purpose. */
export const blocking = (findings: readonly CompletenessFinding[]): CompletenessFinding[] => findings.filter(finding => finding.severity === 'block');

/** Findings in a stable order: blocking first, then by status and requirement. */
export function sortFindings(findings: readonly CompletenessFinding[]): CompletenessFinding[] {
  const order: Readonly<Record<FindingStatus, number>> = { missing: 0, invalid: 1, unverified: 2, expiring: 3 };
  return [...findings].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'block' ? -1 : 1)
    || order[a.status] - order[b.status]
    || a.requirement.key.localeCompare(b.requirement.key));
}
