/**
 * What the pack's check of an Arrangement reads besides the Arrangement itself: the relationship's
 * contract (contract terms of the same Movement, else those in force) and the `worktime.*` Rule
 * Parameters it resolves for the relationship on the date.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { resolveRuleParameter } from '../../../kernel/rules';
import type { LocalDate } from '../../../kernel/time';
import { type ContractTermsFact, facts } from '../../people';
import type { ContractView, ParameterValues } from './ports';

const objectOf = (value: unknown): Record<string, unknown> | null => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null);

/** Contracted weekly hours (a decimal text such as `"44"` or `"37.5"`) as seconds. */
export function weeklySecondsOf(hours: string | null | undefined): number | null {
  if (hours === null || hours === undefined || hours === '') return null;
  const value = Number(hours);
  return Number.isFinite(value) ? Math.round(value * 3600) : null;
}

/** The contract as the pack reads it: from the same Movement's contract terms, else the ones in force. */
export async function contractViewOf(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate; kind: string; earlier?: Readonly<Record<string, unknown>> | undefined }): Promise<ContractView> {
  let terms = objectOf(input.earlier?.contract_terms) as Partial<ContractTermsFact> | null;
  if (!terms) {
    try {
      const view = await facts(ctx, { relationshipId: input.relationshipId, date: input.date, groups: ['contract_terms'] });
      const reading = view.groups.contract_terms;
      if (reading?.state === 'known') terms = reading.value as ContractTermsFact;
    }
    catch {
      terms = null;
    }
  }
  return {
    kind: input.kind,
    category: terms?.workerCategory ?? null,
    subtype: terms?.contractSubtype ?? null,
    weeklySeconds: weeklySecondsOf(terms?.weeklyHours),
  };
}

/** The values of the parameters that resolve for the relationship on the date; the others with their status. */
export async function resolveParameterValues(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate; keys: readonly string[] }): Promise<ParameterValues> {
  const values: Record<string, ParameterValues['values'][string]> = {};
  const unresolved: { key: string; status: string }[] = [];
  for (const key of input.keys) {
    try {
      const resolution = await resolveRuleParameter(ctx, { parameter: key, relationshipId: input.relationshipId, date: input.date });
      if (resolution.status === 'resolved' && resolution.value !== null) values[key] = resolution.value;
      else unresolved.push({ key, status: resolution.status });
    }
    catch {
      unresolved.push({ key, status: 'unavailable' });
    }
  }
  return { values, unresolved };
}
