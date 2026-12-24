/**
 * The shapes the `requirements/completeness` routes answer with, as the client reads them, and the
 * pure helpers the completeness list and the flags share. No Nuxt, no Vue runtime.
 */

/** The contribution ids, the same as the server halves'. */
export const INCOMPLETE_RECORDS = 'requirements-completeness.incomplete';
export const COMPLETENESS_SECTION = 'requirements-completeness.section';
export const TEAM_BADGE = 'requirements-completeness.team_flags';

export type FindingStatus = 'missing' | 'invalid' | 'unverified' | 'expiring';

export interface Finding {
  readonly relationshipId: string;
  readonly requirement: { readonly key: string; readonly labelKey: string; readonly documentType: string | null; readonly field: string | null };
  readonly status: FindingStatus;
  readonly severity: 'block' | 'warn';
  readonly source: 'pack' | 'organization' | 'area';
  readonly blocks: string;
  readonly fix: { readonly kind: string; readonly labelKey: string };
}

/** A Requirement Exemption in force, as HR sees it beside the findings. */
export interface Exemption {
  readonly id: string;
  readonly relationshipId: string;
  readonly requirementKey: string;
  readonly purpose: string;
  readonly reason: string;
  readonly followUpBy: string;
  readonly decidedBy: string;
  readonly decidedAt: string;
  readonly liftedAt: string | null;
  readonly version: number;
  /** The copy key of the requirement; `null` once nothing would be missing anyway. */
  readonly labelKey: string | null;
}

export interface RelationshipCompleteness {
  readonly relationshipId: string;
  readonly legalEntityId: string;
  readonly findings: readonly Finding[];
  readonly blocking: number;
  /** Empty on the person's own view. */
  readonly exemptions: readonly Exemption[];
}

/** Whether HR may exempt a finding: never a capability Huvela lacks, never the primary Identifier. */
export const isExemptable = (finding: Finding): boolean =>
  !finding.requirement.key.startsWith('capability:') && finding.requirement.field !== 'primary_identifier';

export interface PersonCompleteness {
  readonly personId: string | null;
  readonly purpose: string;
  readonly on: string;
  readonly self: boolean;
  readonly relationships: readonly RelationshipCompleteness[];
}

export interface TeamFlag {
  readonly relationshipId: string;
  readonly personId: string;
  readonly blocking: number;
  readonly warnings: number;
}

type BadgeColor = 'neutral' | 'info' | 'success' | 'warning' | 'error';

export const FINDING_COLORS: Readonly<Record<FindingStatus, BadgeColor>> = {
  missing: 'error',
  invalid: 'error',
  unverified: 'info',
  expiring: 'warning',
};
