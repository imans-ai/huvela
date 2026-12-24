/**
 * What the Opening routes answer, as the screens read it (mirrors the server's views; client code
 * never imports `server/`).
 */
import type { StageKind } from '../configuration/types';
import type { Labelled, SlotCounts } from '../requisitions/types';

export const OPENING_STATES = ['draft', 'open', 'paused', 'closed', 'cancelled'] as const;
export type OpeningState = (typeof OPENING_STATES)[number];

export const TEAM_ROLES = ['recruiter', 'hiring_manager', 'interviewer'] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export const CRITERION_KINDS = ['requirement', 'assessed'] as const;
export type CriterionKind = (typeof CRITERION_KINDS)[number];

export type OpeningAction = 'change_team' | 'save_stages' | 'save_criteria' | 'pause' | 'resume' | 'close' | 'cancel';
export type DecisionRight = 'hiring_manager' | 'lead_recruiter' | 'both';

export interface OpeningSummary {
  readonly id: string;
  readonly number: string;
  readonly title: string;
  readonly state: OpeningState;
  readonly confidential: boolean;
  readonly legalEntity: Labelled;
  readonly unit: Labelled;
  readonly requisition: { readonly id: string; readonly number: string; readonly slots: SlotCounts };
  readonly myRoles: readonly TeamRole[];
  readonly lead: Labelled | null;
  readonly openedAt: string | null;
  readonly ageDays: number | null;
  readonly version: number;
}

export interface TeamMember {
  readonly id: string;
  readonly person: Labelled;
  readonly role: TeamRole;
  readonly lead: boolean;
  readonly validFrom: string;
}

export interface OpeningStage {
  readonly id: string;
  readonly kind: StageKind;
  readonly name: string;
  readonly expectedDays: number | null;
  readonly kitBinding?: { readonly kitVersionId: string; readonly criteria: readonly { readonly questionId: string; readonly criterionId: string }[] } | null;
}

export interface Criterion {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly kind: CriterionKind;
  readonly monthsInActivity: number | null;
  readonly competency: { readonly id: string; readonly label: string; readonly version: string | null } | null;
}

export interface OpeningDetail extends OpeningSummary {
  readonly decisionRight: DecisionRight;
  readonly pipelineRevision: number;
  readonly pausedReason: string | null;
  readonly closedReason: string | null;
  readonly team: readonly TeamMember[];
  readonly stages: readonly OpeningStage[];
  readonly criteria: readonly Criterion[];
  readonly actions: readonly OpeningAction[];
}

export interface WorklistRequisition {
  readonly id: string;
  readonly number: string;
  readonly title: string;
  readonly unit: Labelled;
  readonly validUntil: string | null;
}

export interface RecruitingWorklist {
  readonly myOpenings: readonly (OpeningSummary & { readonly ageing: boolean })[];
  readonly filled: readonly OpeningSummary[];
  readonly toAuthorise: readonly WorklistRequisition[];
  readonly validityEnding: readonly WorklistRequisition[];
  readonly ageingDays: number;
}

export interface OpeningResult {
  readonly id: string;
  readonly number: string;
  readonly state: OpeningState;
  readonly pipelineRevision: number;
  readonly version: number;
}

export interface RequirementFinding {
  readonly index: number;
  readonly severity: 'block' | 'warn';
  readonly code: string;
  readonly legalReference: string | null;
}

export interface PersonChoice {
  readonly personId: string;
  readonly name: string;
}
