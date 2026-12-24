import type { Id } from '../../../kernel/ids';

export const hazardCategories = ['physical', 'chemical', 'biological', 'ergonomic', 'accident', 'psychosocial'] as const;
export interface Hazard {
  category: typeof hazardCategories[number] | null;
  code: string;
  tableVersion?: string | null;
  evaluation?: 'qualitative' | 'quantitative' | null;
  intensity?: string | null;
  unit?: string | null;
  limit?: string | null;
  technique?: string | null;
  pattern?: string | null;
  collectiveControls?: string | null;
  administrativeControls?: string | null;
  equipmentTypes?: string[] | null;
  declaredEffective?: boolean | null;
  statedRisk?: string | null;
  prohibitedForMinors?: boolean;
}

export type Trigger = 'hire' | 'movement' | 'return' | 'exclusion' | 'manual';
export type ReviewState = 'open' | 'proposed' | 'confirmed' | 'superseded' | 'cancelled';
export interface Proposal { groupId: Id; groupVersionId: Id; ruleId: Id; ruleVersion: number }
export interface Decision {
  action: 'confirm' | 'replace' | 'end' | 'no_change';
  groupId: Id;
  groupVersionId?: Id;
  activities?: string;
}

export const VIEW = 'huvela.safety.view';
export const MANAGE = 'huvela.safety.exposure_manage';
export const DOCUMENTS = 'huvela.safety.documents_manage';
export const HAZARD_PAY = 'huvela.safety.hazard_pay_view';
