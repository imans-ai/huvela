/**
 * The impact simulation of a structure version or draft against the workforce on a date: the
 * relationships in force the structure would apply to, people below the minimum and above the
 * maximum, missing inputs, and the cost to bring everyone below to the minimum per month and
 * annualised, by Legal Entity and Establishment. Stored with the draft and with the publication as
 * its input snapshot, so a later reader sees what was known.
 *
 * The population is every relationship of the scope's Legal Entities in force on the date
 * (`people.relationshipsIn`, read for the Organization: publishing a structure is an Organization
 * act authorised by its Host Permission, and the snapshot holds counts and totals only) to which the
 * structure would apply once the content is in force, the other structures staying as they are.
 * Pay comes through `payFacts`; while no area answers it the snapshot says `unsupported` and
 * counts the population and the missing grades and ranges only. Publishing never waits on pay.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { relationshipsIn } from '../../people';
import { ONE, type Scaled, ZERO, format, parse, plus, times } from './domain/decimal';
import { gapToMinimum, normalise, positionOf, toMonthly } from './domain/measure';
import { rangeOf } from './domain/ranges';
import { resolve } from './domain/scope';
import { gradesOfJobs } from './grades';
import { type ReferencePayReading, payFacts } from './ports';
import type { SimulationGroup, SimulationSnapshot, StructureContent } from './schema';
import { type StructureRow, allStructures, contentsOn } from './structures';
import { subjectsOf } from './subjects';

interface Tally {
  legalEntityId: string;
  establishmentId: string | null;
  population: number;
  belowMinimum: number;
  aboveMaximum: number;
  missingInputs: number;
  gap: Scaled;
}

export async function simulateImpact(ctx: OperationContext, input: { structure: StructureRow; content: StructureContent; on: LocalDate }): Promise<SimulationSnapshot> {
  const { structure, content, on } = input;
  const listed = await relationshipsIn(ctx, { legalEntityIds: structure.scope.legalEntityIds as readonly Id[], on, reader: 'organization' });
  const subjects = await subjectsOf(ctx, listed.map(row => row.id), on);

  // The structures as they would stand on the date: the others as published, this one with the content.
  const others = (await allStructures(ctx)).filter(row => row.id !== structure.id && (row.retiredOn === null || on < row.retiredOn));
  const contents = await contentsOn(ctx, others.map(row => row.id), on);
  const candidates = [
    ...others.flatMap(row => (contents.has(row.id) ? [{ id: row.id as string, scope: row.scope, item: null }] : [])),
    { id: structure.id as string, scope: structure.scope, item: null },
  ];
  const covered = [...subjects.values()].filter((subject) => {
    const found = resolve(candidates, subject.placement);
    return found.status === 'found' && found.winner.id === structure.id;
  });

  const facts = payFacts();
  const readings = new Map<Id, ReferencePayReading>();
  if (facts.status === 'supported' && covered.length > 0) {
    const ids = covered.map(subject => subject.key as Id);
    for (const [id, reading] of await facts.port.referencePay(ctx, { relationshipIds: ids, date: on, measure: structure.referenceMeasure })) readings.set(id, reading);
  }

  const tallies = new Map<string, Tally>();
  const byEntity = new Map<string, typeof covered>();
  for (const subject of covered) byEntity.set(subject.placement.legalEntityId, [...(byEntity.get(subject.placement.legalEntityId) ?? []), subject]);
  for (const [legalEntityId, group] of byEntity) {
    const grades = await gradesOfJobs(ctx, { jobIds: group.flatMap(subject => (subject.jobId ? [subject.jobId] : [])), legalEntityId: legalEntityId as Id, date: on });
    for (const subject of group) {
      const key = `${legalEntityId}:${subject.placement.establishmentId ?? ''}`;
      const tally = tallies.get(key) ?? { legalEntityId, establishmentId: subject.placement.establishmentId, population: 0, belowMinimum: 0, aboveMaximum: 0, missingInputs: 0, gap: ZERO };
      tallies.set(key, tally);
      tally.population += 1;
      const grade = subject.jobId ? grades.get(subject.jobId) : undefined;
      const range = grade ? rangeOf(content, grade.gradeId) : null;
      if (!range) {
        tally.missingInputs += 1;
        continue;
      }
      if (facts.status !== 'supported') continue;
      const reading = readings.get(subject.key as Id);
      if (!reading || reading.status !== 'known' || reading.arrangement === 'commission_only') {
        tally.missingInputs += 1;
        continue;
      }
      const normalised = normalise({ amount: reading.amount, currency: reading.currency, basis: reading.basis, weeklyHours: subject.weeklyHours }, structure);
      if (normalised.status !== 'normalised') {
        tally.missingInputs += 1;
        continue;
      }
      const position = positionOf(normalised.amount, range);
      if (position.belowMinimum) {
        tally.belowMinimum += 1;
        tally.gap = plus(tally.gap, parse(gapToMinimum(normalised.amount, range)));
      }
      if (position.aboveMaximum) tally.aboveMaximum += 1;
    }
  }

  const read = facts.status === 'supported';
  const monthly = (gap: Scaled): Scaled => toMonthly(gap, structure.basis, structure) ?? ZERO;
  const costs = (gap: Scaled) => (read
    ? { costToMinimumMonthly: format(monthly(gap), 2), costToMinimumAnnual: format(times(monthly(gap), BigInt(structure.paymentsPerYear) * ONE), 2) }
    : { costToMinimumMonthly: null, costToMinimumAnnual: null });
  const groups: SimulationGroup[] = [...tallies.values()]
    .sort((a, b) => a.legalEntityId.localeCompare(b.legalEntityId) || (a.establishmentId ?? '').localeCompare(b.establishmentId ?? ''))
    .map(tally => ({
      legalEntityId: tally.legalEntityId,
      establishmentId: tally.establishmentId,
      population: tally.population,
      belowMinimum: read ? tally.belowMinimum : null,
      aboveMaximum: read ? tally.aboveMaximum : null,
      missingInputs: tally.missingInputs,
      ...costs(tally.gap),
    }));
  const total = [...tallies.values()].reduce((sum, tally) => plus(sum, tally.gap), ZERO);
  const count = (pick: (tally: Tally) => number) => [...tallies.values()].reduce((sum, tally) => sum + pick(tally), 0);
  return {
    on,
    payStatus: read ? 'read' : 'unsupported',
    currency: structure.currency,
    population: count(tally => tally.population),
    belowMinimum: read ? count(tally => tally.belowMinimum) : null,
    aboveMaximum: read ? count(tally => tally.aboveMaximum) : null,
    missingInputs: count(tally => tally.missingInputs),
    ...costs(total),
    groups,
  };
}
