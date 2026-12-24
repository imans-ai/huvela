/**
 * A pack's statutory calendar as a non-authoritative Agenda Source (ADR 0033). The pack ships the
 * `agenda.statutory-calendar` dataset as data; the kernel turns it into a source registered from
 * the agenda's composition file, so the calendar works before the area that owns the obligations
 * exists. An authoritative source registered later for the same family replaces it.
 *
 * For each Legal Entity the pack serves, each deadline and each period whose due day may land in
 * the window, the dataset version in force on the period's first day gives the rule, and the
 * calendar kernel's `deadline` gives the day on the Legal Entity's calendar, with the business-day
 * shift explained. A period past the dataset's or the calendar's coverage is reported as not
 * covered, never guessed. Every item is open: HR marks it done or waived in the agenda.
 */
import { type Calendar, type DeadlineResult, calendarOfLegalEntity, deadline } from '../calendar';
import { type StatutoryDataset, dataset, packFor } from '../country';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import { type LegalEntityView, listLegalEntities } from '../structure';
import { LocalDate } from '../time';
import { inWindow, occurrenceKey, periodsFor } from './domain/agenda';
import {
  type AgendaFamilyCode, type AgendaItem, type AgendaSourceDefinition, STATUTORY_CALENDAR_DATASET, type SourceAnswer, type SourceQuery,
  type StatutoryCalendarContent, type StatutoryDeadline,
} from './ports';

/** How many months before the window a period may start and still fall due inside it. */
const reachOf = (deadlineEntry: StatutoryDeadline) => (deadlineEntry.recurrence.every === 'month' ? 2 : 12);

/** Every family the dataset's versions name, with the copy of its name. */
function familiesOf(statutory: StatutoryDataset<StatutoryCalendarContent>): AgendaFamilyCode[] {
  const codes = new Set<AgendaFamilyCode>();
  for (const version of statutory.dataset.versions) {
    for (const family of version.content.families) codes.add(family.code);
  }
  return [...codes];
}

interface EntityAnswer {
  readonly items: AgendaItem[];
  /** The last day answered, when coverage ended inside the window. */
  readonly coveredUntil: LocalDate | null;
  readonly covered: boolean;
}

async function itemsOfEntity(ctx: OperationContext, entity: LegalEntityView, query: SourceQuery, packCode: string): Promise<EntityAnswer> {
  const items: AgendaItem[] = [];
  let coveredUntil: LocalDate | null = null;
  let covered = false;
  const shorten = (day: LocalDate) => {
    coveredUntil = coveredUntil === null ? day : LocalDate.min(coveredUntil, day);
  };
  let calendar: Calendar | null = null;
  const seen = new Set<string>();
  // Deadlines that share a rule and an anchor (FGTS and the contributions both fall on the 20th) are
  // evaluated once per read: each evaluation reads the Organization's days of the calendar.
  const evaluated = new Map<string, Promise<DeadlineResult>>();
  const dueOf = (rule: StatutoryDeadline['rule'], anchor: LocalDate, on: Calendar) => {
    const memo = `${JSON.stringify(rule)}|${anchor}`;
    let found = evaluated.get(memo);
    if (!found) {
      found = deadline(ctx, { calendar: on, rule, anchor });
      evaluated.set(memo, found);
    }
    return found;
  };
  for (const probe of periodsFor({ every: 'month' }, query.from, query.to, 12)) {
    const found = dataset<StatutoryCalendarContent>(entity, STATUTORY_CALENDAR_DATASET, probe.start);
    if (found.status === 'stale_dataset') {
      shorten(found.coverageUntil);
      continue;
    }
    if (found.status !== 'found') continue;
    covered = true;
    calendar ??= await calendarOfLegalEntity(ctx, { legalEntityId: entity.id });
    for (const entry of found.content.deadlines) {
      for (const period of periodsFor(entry.recurrence, query.from, query.to, reachOf(entry))) {
        // The version in force on the period's first day answers the period; this probe answers only its own month.
        if (period.start < probe.start || period.start > probe.end) continue;
        const key = occurrenceKey(`${packCode}.${entry.code}`, period.label);
        if (seen.has(key)) continue;
        seen.add(key);
        const anchor = entry.anchor === 'period_start' ? period.start : period.end;
        const result = await dueOf(entry.rule, anchor, calendar);
        if (result.status === 'stale_dataset') {
          shorten(LocalDate.addDays(anchor, -1));
          continue;
        }
        if (!inWindow(result.date, query.from, query.to)) continue;
        const prefix = `${found.content.labelPrefix}.deadlines.${entry.code}`;
        items.push({
          key,
          family: entry.family,
          kind: entry.kind,
          titleKey: `${prefix}.title`,
          params: { period: period.label },
          legalEntityId: entity.id,
          due: result.date,
          explanation: {
            ruleKey: `${prefix}.rule`,
            params: { period: period.label, reference: entry.reference },
            citation: entry.source,
            unconfirmed: entry.unconfirmed,
            shiftedFrom: result.explanation.start === result.date ? null : result.explanation.start,
          },
          completion: 'open',
          link: null,
          dataClass: null,
          statutory: true,
        });
      }
    }
  }
  return { items, coveredUntil, covered };
}

/**
 * The non-authoritative source over a pack's statutory calendar: `<pack>.statutory_calendar`, answering
 * the families the dataset names, for the Legal Entities the pack serves.
 */
export function statutoryCalendarSource(statutory: StatutoryDataset<StatutoryCalendarContent>): AgendaSourceDefinition {
  const packCode = statutory.pack.code;
  return {
    code: `${packCode}.statutory_calendar`,
    area: 'agenda',
    families: familiesOf(statutory),
    authoritative: false,
    async items(ctx, query): Promise<SourceAnswer> {
      const wanted = new Set<Id>(query.legalEntityIds);
      const entities = (await listLegalEntities(ctx, { includeInactive: false }))
        .filter(entity => wanted.has(entity.id) && packFor(entity).code === packCode);
      if (entities.length === 0) return { status: 'answered', items: [] };
      const items: AgendaItem[] = [];
      let coveredUntil: LocalDate | null = null;
      let anyCovered = false;
      for (const entity of entities) {
        const answer = await itemsOfEntity(ctx, entity, query, packCode);
        items.push(...answer.items);
        anyCovered ||= answer.covered;
        if (answer.coveredUntil !== null) coveredUntil = coveredUntil === null ? answer.coveredUntil : LocalDate.min(coveredUntil, answer.coveredUntil);
      }
      if (!anyCovered) return { status: 'not_covered', reasonKey: 'huvela.agenda.sources.dataset_not_covered', params: { pack: packCode } };
      return { status: 'answered', items, coveredUntil };
    },
  };
}
