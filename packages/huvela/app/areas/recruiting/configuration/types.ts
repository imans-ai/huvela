/**
 * What the configuration routes answer, as the screens read it (mirrors the server's views; client
 * code never imports `server/`).
 */
export const STAGE_KINDS = ['sourcing', 'application', 'screening', 'assessment', 'interview', 'decision', 'offer'] as const;
export type StageKind = (typeof STAGE_KINDS)[number];

export const CLOSE_OUTCOMES = ['hired', 'rejected', 'withdrawn'] as const;
export type CloseOutcome = (typeof CLOSE_OUTCOMES)[number];

export const REASON_CLASSES = ['person', 'process', 'candidate'] as const;
export type ReasonClass = (typeof REASON_CLASSES)[number];

export type RequisitionApproval = 'required' | 'not_required';

export interface TemplateStage {
  readonly kind: StageKind;
  readonly name: string;
  readonly expectedDays: number | null;
}

export interface PipelineTemplate {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly active: boolean;
  readonly version: number;
  readonly stages: readonly TemplateStage[];
}

export interface CloseReason {
  readonly id: string;
  readonly code: string;
  /** `null`: a starter reason, named by `huvela.recruiting.configuration.close_reasons.<code>`. */
  readonly name: string | null;
  readonly outcome: CloseOutcome;
  readonly reasonClass: ReasonClass;
  readonly requiresNote: boolean;
  readonly active: boolean;
  readonly version: number;
}

export interface RecruitingConfiguration {
  readonly settings: { readonly requisitionApproval: RequisitionApproval; readonly planEnforcement: string; readonly confidentialByDefault: boolean; readonly identityHiddenUntil: string | null; readonly version: number };
  readonly templates: readonly PipelineTemplate[];
  readonly closeReasons: readonly CloseReason[];
  readonly canConfigure: boolean;
}

/** A stage as the stage editor holds it. */
export interface StageRow {
  /** A local key for the list. */
  readonly key: string;
  /** An existing stage of an Opening; its kind cannot change. */
  readonly id?: string | null;
  kind: StageKind;
  name: string;
  expectedDays: number | null;
}
