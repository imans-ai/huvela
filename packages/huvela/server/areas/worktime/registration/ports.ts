/**
 * Ports declared by operation group `registration` of the `worktime` area (Country Pack ports,
 * registries other areas fill). Re-exported by the area's `ports.ts`, the file Country Packs
 * import.
 */
import { definePort } from '../../../kernel/country';

export interface TreatmentProgram {
  readonly name: string;
  readonly release: string;
  readonly developerKind: string;
  readonly developerNumber: string;
  readonly developerName: string;
  readonly email: string;
}

export interface AejInput {
  readonly registrationKind: string;
  readonly registrationNumber: string;
  readonly employer: string;
  readonly from: string;
  readonly to: string;
  readonly generatedAt: string;
  readonly recorders: readonly { id: string; classification: string; registration: string }[];
  readonly workers: readonly { id: string; cpf: string; name: string; registration?: string }[];
  readonly schedules: readonly { id: string; minutes: number; times: readonly string[] }[];
  readonly marks: readonly { worker: string; at: string; recorder?: string; kind: 'E' | 'S' | 'D'; pair?: number; source: 'O' | 'I' | 'P' | 'X' | 'T'; schedule?: string; reason?: string }[];
  readonly movements: readonly { worker: string; day: string; kind: 'weekly_rest' | 'unjustified' | 'credit' | 'debit' | 'holiday_rest'; seconds?: number }[];
  readonly program: TreatmentProgram | null;
}

export interface FilesRules {
  serialiseAej(input: AejInput): Uint8Array;
  domesticCategory(category: string): boolean;
  contractualMinutes(input: { work: readonly { from: number; to: number }[]; unpaidBreakSeconds: number }): number;
  recorderWarning(input: { employees: number; domestic: boolean; formalRecorder: boolean }): boolean;
}

export const filesPort = definePort<FilesRules>({ name: 'worktime.files', statutory: true, labelKey: 'huvela.timeclock.inspection.title' });
