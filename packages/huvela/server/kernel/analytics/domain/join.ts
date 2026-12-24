/**
 * The joins of the analytics engine: a fact meets the Population Spine by relationship and date,
 * and a Dimension Source by relationship and date, and each meets exactly one interval or none. Two
 * intervals of one relationship that overlap, or a Person fact that meets two relationships on its
 * date, would count the fact twice: the join refuses them (`join_cardinality`) rather than multiply
 * facts.
 */
import { HuvelaError } from '../../errors';
import { LocalDate } from '../../time';
import { type Period, overlap } from './periods';

/** One interval of the Population Spine: coded employment coordinates, no names. */
export interface SpineInterval {
  readonly relationshipId: string;
  readonly personId: string;
  readonly legalEntityId: string;
  readonly establishmentId: string | null;
  /** The relationship's unit and every unit above it on these dates, the unit itself last. */
  readonly units: readonly string[];
  readonly from: LocalDate;
  /** The last day, included; `null` while it runs. */
  readonly to: LocalDate | null;
  /** The record is retained-restricted (ADR 0162). */
  readonly restricted: boolean;
  /** The spine's other coded dimensions (`kind`, `worker_category`, `counts_as_headcount`). */
  readonly values: Readonly<Record<string, string | null>>;
}

/** A dated value of a Dimension Source. */
export interface DimensionInterval {
  readonly relationshipId: string;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  readonly value: string | null;
}

interface Dated {
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

const endOf = (row: Dated) => row.to ?? ('9999-12-31' as LocalDate);

const covers = (row: Dated, date: LocalDate) => row.from <= date && date <= endOf(row);

/** The refusal of a join that would count a fact more than once. */
export function joinCardinality(what: string): HuvelaError {
  return new HuvelaError('domain_rule_violated', {
    i18nKey: 'huvela.analytics.errors.join_cardinality',
    params: { what },
    message: `analytics: ${what} meets more than one interval`,
    details: { rule: 'analytics.join_cardinality', what },
  });
}

function byRelationship<T extends Dated & { readonly relationshipId: string }>(rows: readonly T[], what: string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    if (row.to !== null && row.to < row.from) throw new RangeError(`${what} of ${row.relationshipId} ends before it starts`);
    const list = map.get(row.relationshipId) ?? [];
    list.push(row);
    map.set(row.relationshipId, list);
  }
  for (const [relationshipId, list] of map) {
    list.sort((a, b) => LocalDate.compare(a.from, b.from));
    for (let index = 1; index < list.length; index += 1) {
      if (list[index]!.from <= endOf(list[index - 1]!)) throw joinCardinality(`${what} of ${relationshipId}`);
    }
  }
  return map;
}

/** The spine read for one evaluation, indexed for the joins. */
export interface SpineIndex {
  /** The relationship's interval on a date, or none. */
  on(relationshipId: string, date: LocalDate): SpineInterval | null;
  /** The Person's interval on a date, or none; two relationships on that date are refused. */
  ofPerson(personId: string, date: LocalDate): SpineInterval | null;
  /** The relationship's last interval that meets a period. */
  lastWithin(relationshipId: string, period: Period): SpineInterval | null;
  /** The parts of a period on each of the relationship's intervals. */
  segments(relationshipId: string, period: Period): { readonly row: SpineInterval; readonly period: Period }[];
  readonly relationshipIds: readonly string[];
  readonly personIds: readonly string[];
}

export function indexSpine(rows: readonly SpineInterval[]): SpineIndex {
  const relationships = byRelationship(rows, 'The spine');
  const persons = new Map<string, SpineInterval[]>();
  for (const row of rows) persons.set(row.personId, [...(persons.get(row.personId) ?? []), row]);
  const asPeriod = (row: SpineInterval): Period => ({ from: row.from, to: endOf(row) });
  return {
    on: (relationshipId, date) => relationships.get(relationshipId)?.find(row => covers(row, date)) ?? null,
    ofPerson(personId, date) {
      const found = (persons.get(personId) ?? []).filter(row => covers(row, date));
      if (found.length > 1) throw joinCardinality(`A fact about ${personId}`);
      return found[0] ?? null;
    },
    lastWithin(relationshipId, period) {
      const list = relationships.get(relationshipId) ?? [];
      return [...list].reverse().find(row => overlap(asPeriod(row), period) !== null) ?? null;
    },
    segments(relationshipId, period) {
      const out: { row: SpineInterval; period: Period }[] = [];
      for (const row of relationships.get(relationshipId) ?? []) {
        const part = overlap(asPeriod(row), period);
        if (part) out.push({ row, period: part });
      }
      return out;
    },
    relationshipIds: [...relationships.keys()],
    personIds: [...persons.keys()],
  };
}

/** A Dimension Source read for one evaluation, indexed for the joins. */
export interface DimensionIndex {
  on(relationshipId: string, date: LocalDate): string | null;
  /** The days inside `period` where the value changes, after its first day. */
  changes(relationshipId: string, period: Period): LocalDate[];
}

export function indexDimension(code: string, rows: readonly DimensionInterval[]): DimensionIndex {
  const relationships = byRelationship(rows, `The dimension ${code}`);
  return {
    on: (relationshipId, date) => relationships.get(relationshipId)?.find(row => covers(row, date))?.value ?? null,
    changes(relationshipId, period) {
      const days = new Set<LocalDate>();
      for (const row of relationships.get(relationshipId) ?? []) {
        if (period.from < row.from && row.from <= period.to) days.add(row.from);
        const after = row.to === null ? null : LocalDate.addDays(row.to, 1);
        if (after && period.from < after && after <= period.to) days.add(after);
      }
      return [...days].sort();
    },
  };
}

/** A period cut at the given days, each day starting a new part. */
export function splitAt(period: Period, days: readonly LocalDate[]): Period[] {
  const cuts = [...new Set(days)].filter(day => period.from < day && day <= period.to).sort();
  const parts: Period[] = [];
  let from = period.from;
  for (const day of cuts) {
    parts.push({ from, to: LocalDate.addDays(day, -1) });
    from = day;
  }
  parts.push({ from, to: period.to });
  return parts;
}
