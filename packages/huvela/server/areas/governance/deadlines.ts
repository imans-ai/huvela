/**
 * Governance deadlines: the legal deadline of a data-subject request or of an incident
 * communication, read from the Country Pack serving each Legal Entity (`governance.deadlines`) and
 * counted on that Legal Entity's calendar. A record that spans Legal Entities takes the earliest. A
 * pack that lists no deadline, or a calendar whose dataset does not cover the date, gives none: the
 * screen says the deadline is unknown rather than inventing one.
 */
import { type DatasetPin, dataset } from '../../kernel/country';
import { type RelativeRule, calendarOfLegalEntity, deadline } from '../../kernel/calendar';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { getLegalEntity } from '../../kernel/structure';
import type { LocalDate } from '../../kernel/time';
import type { StoredDeadline } from './deadline-types';
import { DEADLINES_DATASET, type GovernanceDeadlineEntry, type GovernanceDeadlineRule, type GovernanceDeadlinesContent } from './ports';

/** The calendar kernel's rule for a pack's governance rule. */
function calendarRule(rule: GovernanceDeadlineRule): RelativeRule {
  const dayKind = rule.dayKind ?? undefined;
  if (rule.unit === 'business_days') return { kind: 'relative', amount: rule.amount, unit: 'business_days', direction: 'after', dayKind: dayKind ?? 'labour' };
  return rule.nextBusinessDay
    ? { kind: 'relative', amount: rule.amount, unit: 'calendar_days', direction: 'after', dayKind: dayKind ?? 'labour', shift: 'later' }
    : { kind: 'relative', amount: rule.amount, unit: 'calendar_days', direction: 'after' };
}

async function oneEntity(ctx: OperationContext, legalEntityId: Id, input: { kind: keyof GovernanceDeadlinesContent; key: string; anchor: LocalDate }): Promise<StoredDeadline | null> {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  const found = dataset<GovernanceDeadlinesContent>(entity, DEADLINES_DATASET, input.anchor);
  if (found.status !== 'found') return null;
  const group = found.content[input.kind];
  const entry: GovernanceDeadlineEntry | undefined = Object.hasOwn(group, input.key) ? group[input.key] : undefined;
  if (!entry) return null;
  const calendar = await calendarOfLegalEntity(ctx, { legalEntityId });
  const result = await deadline(ctx, { calendar, rule: calendarRule(entry.rule), anchor: input.anchor });
  if (result.status !== 'found') return null;
  const versions: DatasetPin[] = [found.pin, ...result.versions];
  return {
    dueOn: result.date,
    legalEntityId,
    rule: entry.rule,
    source: entry.source,
    awaitingValidation: entry.awaitingValidation,
    note: entry.note,
    versions,
    organizationDays: [...result.organizationDays],
  };
}

/**
 * The deadline of a request (`kind: 'requests'`, `key`: the right) or an incident communication
 * (`kind: 'incidents'`, `key`: `authority` or `subjects`) counted from `anchor`: the earliest over
 * `legalEntityIds`, or `null` when no Legal Entity's pack knows one.
 */
export async function governanceDeadline(ctx: OperationContext, input: { legalEntityIds: readonly Id[]; kind: keyof GovernanceDeadlinesContent; key: string; anchor: LocalDate }): Promise<StoredDeadline | null> {
  let earliest: StoredDeadline | null = null;
  for (const legalEntityId of input.legalEntityIds) {
    const found = await oneEntity(ctx, legalEntityId, input);
    if (found && (earliest === null || found.dueOn < earliest.dueOn)) earliest = found;
  }
  return earliest;
}
