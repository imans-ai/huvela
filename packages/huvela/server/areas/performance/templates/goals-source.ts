import { AsyncLocalStorage } from 'node:async_hooks';
import { type OperationContext, defineContribution } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { GoalSnapshot } from './domain/goals';

export interface GoalsSource {
  assessmentSnapshot(ctx: OperationContext, input: { readonly relationshipId: Id; readonly period: { readonly from: LocalDate; readonly to: LocalDate } }): Promise<GoalSnapshot>;
}

let registered: GoalsSource | null = null;
const source = defineContribution<GoalsSource | null>('performance-goals-source', () => registered);
const demoSource = new AsyncLocalStorage<GoalsSource>();

export function registerGoalsSource(adapter: GoalsSource): () => void {
  const previous = registered;
  registered = adapter;
  return () => {
    if (registered === adapter) registered = previous;
  };
}

export const provideGoalsSource = source.provide;
export const goalsSource = (ctx: OperationContext) => demoSource.getStore() ?? source.of(ctx);

/** Scope fictional evidence to one demo operation without changing the Organization's adapter. */
export function withDemoGoalsSource<T>(adapter: GoalsSource, run: () => T): T {
  return demoSource.run(adapter, run);
}
