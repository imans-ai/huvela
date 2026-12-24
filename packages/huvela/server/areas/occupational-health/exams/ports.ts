/**
 * Ports declared by operation group `exams` of the `occupational-health` area (pack ports, ports
 * other modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import { definePort } from '../../../kernel/country';

export const purposes = ['admission', 'periodic', 'return', 'risk_change', 'termination', 'point_monitoring'] as const;
export type ExamPurpose = typeof purposes[number];

export interface ExamRules {
  readonly admissionRequired: (kind: string) => boolean;
  readonly ceiling: (exposed: boolean | null, documentedExemption: boolean) => number | null;
  readonly terminationDays: number;
  readonly terminationExempt: (grade: number | null, elapsedDays: number) => boolean;
  readonly conclusions: Readonly<Record<string, 'fit' | 'unfit'>>;
  readonly purposeCodes: Partial<Record<ExamPurpose, number>>;
}

export const examRules = definePort<ExamRules>({ name: 'occupational-health.exams', statutory: false, labelKey: 'huvela.occupational_health.nav.exams' });
