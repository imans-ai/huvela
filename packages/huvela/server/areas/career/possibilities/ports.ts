/**
 * Ports declared by operation group `possibilities` of the `career` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

export interface PossibilitySubject { relationshipId: Id; jobId: Id; date: LocalDate }
export interface PayDisclosure { minimum: string; maximum: string; currency: string }
export interface CareerPerformanceResults { state: 'unknown' | 'released'; references?: readonly Id[] }
export interface CareerPossibilityPorts {
  payDisclosure?(ctx: OperationContext, input: PossibilitySubject): Promise<PayDisclosure | null>;
  performanceResults?(ctx: OperationContext, input: PossibilitySubject): Promise<CareerPerformanceResults>;
}

let ports: CareerPossibilityPorts = {};
export function registerCareerPossibilityPorts(adapter: CareerPossibilityPorts): () => void {
  const previous = ports;
  ports = adapter;
  return () => {
    if (ports === adapter) ports = previous;
  };
}

export const performanceResults = async (ctx: OperationContext, subject: PossibilitySubject): Promise<CareerPerformanceResults> =>
  await ports.performanceResults?.(ctx, subject) ?? { state: 'unknown' };

export const payDisclosure = async (ctx: OperationContext, subject: PossibilitySubject): Promise<PayDisclosure | null> =>
  await ports.payDisclosure?.(ctx, subject) ?? null;
