/**
 * Ports declared by operation group `occurrences` of the `safety` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import { definePort, type DatasetPin } from '../../../kernel/country';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant, LocalDate } from '../../../kernel/time';

export const kinds = ['accident', 'commuting_accident', 'near_miss', 'unsafe_condition', 'property_damage', 'work_refusal', 'occupational_disease'] as const;
export type Kind = typeof kinds[number];
export const consequences = ['none', 'first_aid', 'medical_treatment', 'restricted_work', 'lost_time', 'permanent', 'fatal'] as const;
export type Consequence = typeof consequences[number];
export interface Classification { kind: Kind; consequence: Consequence; injured: boolean }
export type Reportability = 'reportable' | 'not_reportable' | 'undetermined';
export type AttestationStatus = 'complete' | 'missing' | 'held_by_provider';
interface AccidentNotice {
  readonly eventType: string;
  readonly layout: string;
  readonly fields: readonly { field: string; value: string | null; labelKey: string; source: string; dataClass: 'employment' | 'health_occupational' | 'health_clinical'; required: boolean }[];
  readonly missing: readonly string[];
  readonly notes: readonly string[];
}
export interface AccidentRules {
  readonly version: string;
  readonly source: string;
  readonly bases: Readonly<Record<string, Reportability>>;
  proposeReportability(facts: Classification): string;
  covers(relationshipKind: string): boolean;
  deadline(instant: Instant, death: boolean): { immediate: Instant } | { businessDays: number };
  codedFacts(facts: Readonly<Record<string, string>>): Record<string, string> | null;
  readonly filing: { readonly eventType: string; readonly family: string; readonly definitionCode: string };
  buildNotice(input: { readonly layout: string; readonly kind: string; readonly at: Instant; readonly codes: Readonly<Record<string, string>>; readonly clinical: { readonly diagnosisCode: string | null; readonly physician: string | null; readonly diagnosisTable: string | null } | null }): AccidentNotice;
  readonly deathChecklist: readonly string[];
}
export const occurrencePack = definePort<{
  investigationRequired(classification: Classification): 'required' | 'recommended' | 'optional';
  accident?: AccidentRules;
}>({ name: 'safety.occurrences', statutory: false, labelKey: 'huvela.safety.nav.occurrences' });

interface AccidentAttestationPort {
  attestationStatus(ctx: OperationContext, input: { reportId: Id }): Promise<AttestationStatus>;
}
let attestation: AccidentAttestationPort | undefined;
export function registerAccidentAttestation(adapter: AccidentAttestationPort) {
  attestation = adapter;
  return () => {
    if (attestation === adapter) attestation = undefined;
  };
}
export const clinicalSectionOf = (ctx: OperationContext, reportId: Id) => attestation?.attestationStatus(ctx, { reportId }) ?? Promise.resolve('missing' as const);

export interface AccidentDeadline {
  readonly anchor: LocalDate;
  readonly on: LocalDate;
  readonly at: Instant;
  readonly ruleVersion: string;
  readonly source: string;
  readonly packRelease: string;
  readonly calendar: readonly DatasetPin[];
  readonly organizationDays: readonly string[];
}

interface Ethics {
  channel(ctx: OperationContext, input: { legalEntityId: Id }): Promise<{ receiving: boolean; address: string | null }>;
  intake(ctx: CommandContext, input: { id: Id; text: string; reporterPersonId: Id | null }): Promise<{ referralId: Id }>;
}
let ethics: Ethics | undefined;
export function registerOccurrenceEthics(adapter: Ethics) {
  ethics = adapter;
}
export const occurrenceEthics = () => ethics;
