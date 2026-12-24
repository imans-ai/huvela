/**
 * Ports declared by operation group `requirements` of the `safety` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import { definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { ItemDetails } from '../equipment/model';
import type { Rule, State } from './domain/evaluation';

export type StatutoryRequirement = Omit<Rule, 'from' | 'source'> & { hazards?: string[]; activities?: string[] };
export interface RequirementsPack {
  equipmentTypes: readonly string[];
  rules: readonly StatutoryRequirement[];
  checkIssue(item: ItemDetails, date: LocalDate): 'valid' | 'unknown' | 'expired_product' | 'invalid_certificate';
}
export const requirementsPack = definePort<RequirementsPack>({ name: 'safety.requirements', statutory: false, labelKey: 'huvela.safety.nav.requirements' });

export interface ExamFinding { key: string; target: string; dueOn: LocalDate; state: State }
export interface RequirementEvidence {
  certificationStatus(ctx: OperationContext, input: { relationshipId: Id; certificationCodes: readonly string[]; date: LocalDate }): Promise<ReadonlyMap<string, State>>;
  examFindings(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate }): Promise<readonly ExamFinding[]>;
}
const unknownEvidence: RequirementEvidence = {
  async certificationStatus() {
    return new Map();
  },
  async examFindings() {
    return [];
  },
};
let evidence = unknownEvidence;
export function registerRequirementEvidence(adapter: RequirementEvidence): void {
  evidence = adapter;
}
export function requirementEvidence(): RequirementEvidence {
  return evidence;
}
