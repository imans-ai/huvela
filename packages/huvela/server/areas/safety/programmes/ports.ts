/**
 * Ports declared by operation group `programmes` of the `safety` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import { definePort } from '../../../kernel/country';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export interface ServiceRequirement { specialty: string; weeklyHours: number; positions: number }
export interface SafetyMetricDefinition {
  key: string;
  multiplier: number;
  consequences: readonly string[];
  commuting: boolean;
  thirdParties: boolean;
  deaths: boolean;
}
export const programmesPack = definePort<{
  version: string;
  sizing?: (grade: number, headcount: number) => ServiceRequirement[] | null;
  harassmentDuty?: boolean;
  metric: SafetyMetricDefinition;
}>({ name: 'safety.programmes', statutory: false, labelKey: 'huvela.safetyProgrammes.title' });

export type EvidenceSlot = 'met' | 'gap' | 'unknown';
export interface ProgrammeEvidence {
  channel?: (ctx: OperationContext, legalEntityId: Id) => Promise<EvidenceSlot>;
  acceptance?: (ctx: OperationContext, input: { establishmentId: Id; legalEntityId: Id; from: LocalDate; to: LocalDate; policyId: Id }) => Promise<EvidenceSlot>;
  training?: (ctx: OperationContext, input: { establishmentId: Id; from: LocalDate; to: LocalDate; certificationCode: string }) => Promise<EvidenceSlot>;
  exposureHours?: (ctx: OperationContext, input: { establishmentId: Id; month: LocalDate }) => Promise<{ hours: number; source: 'measured' } | null>;
  lostDays?: (ctx: OperationContext, input: { absenceId: Id; from: LocalDate; to: LocalDate }) => Promise<number | null>;
}
let evidence: ProgrammeEvidence = {};
export function registerProgrammeEvidence(adapter: ProgrammeEvidence) {
  const previous = evidence;
  evidence = adapter;
  return () => {
    evidence = previous;
  };
}
export const programmeEvidence = () => evidence;
