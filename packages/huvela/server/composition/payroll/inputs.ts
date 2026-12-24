/**
 * Composition registration of operation group `inputs` of the `payroll` area: the `pay` and
 * `people` Input Sources, adapted here from those areas' entry points (lower areas expose plain
 * reads; composition wires them into the higher area's registry). Time, time off and benefits
 * register their sources in their own files here; compensation registers none.
 *
 * - `pay`: the population is every relationship employed in the period (active on its last day, or
 *   ended inside it) whose base pay names the run's schedule in the period (`pay.payrollInputs`);
 *   its facts are the dated base pay segments with their day counts and the contractual rate they
 *   refer to (`pay.base_segment`), never a prorated amount; it returns the base pay readings it
 *   used, and watches the stream `pay.element_classification` of the run's Legal Entity, since the
 *   classification of every element a line names is part of what goes out, and the stream
 *   `pay.collective_adjustment` of each relationship on the run, so that a Collective Adjustment
 *   reaching someone who left after its data-base records a Period Impact (ADR 0170).
 * - `people`: one context fact per relationship (`people.employment`: Registration Number, Worker
 *   Category, kind, start and end), with the readings of the status and contract terms fact groups.
 *   Both are Timelines, whose later writes raise their own Period Impacts: it watches no stream.
 */
import { createHash } from 'node:crypto';
import { type InputFactDraft, defineInputSource, registerInputSource } from '../../areas/payroll';
import { factsMany, statuses, traitsMany } from '../../areas/people';
import { classificationStream, collectiveAdjustmentStream, payrollInputs } from '../../areas/pay';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { LocalDate } from '../../kernel/time';
import type { TimelineReading } from '../../kernel/timeline';

import { register as registerTime } from './time';
import { register as registerTimeOff } from './time-off';

/** A revision: the hash of what a source read. */
const revisionOf = (parts: readonly string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

/** Of a set of relationships, those employed in a period: active on its last day, or ended inside it. */
async function employedIn(ctx: OperationContext, ids: readonly Id[], from: LocalDate, to: LocalDate): Promise<ReadonlySet<Id>> {
  const atEnd = await statuses(ctx, { relationshipIds: ids, date: to });
  const out = new Set<Id>();
  for (const id of ids) {
    const status = atEnd.get(id);
    if (!status) continue;
    if (status.state === 'active') out.add(id);
    else if (status.state === 'ended' && status.from !== null && LocalDate.compare(status.from, from) > 0) out.add(id);
  }
  return out;
}

const paySource = defineInputSource({
  id: 'pay',
  labelKey: 'huvela.payroll.sources.pay',
  factTypes: [{ type: 'pay.base_segment', labelKey: 'huvela.payroll.fact_types.pay_base_segment', unit: 'days', mapped: true }],
  streams: [classificationStream.name, collectiveAdjustmentStream.name],
  async population(ctx, scope) {
    const inputs = await payrollInputs(ctx, { legalEntityId: scope.legalEntityId, payScheduleId: scope.payScheduleId, from: scope.periodFrom, to: scope.periodTo });
    if (scope.runKind === 'thirteenth_first' || scope.runKind === 'thirteenth_second') {
      const atEnd = await statuses(ctx, { relationshipIds: inputs.map(item => item.relationshipId), date: scope.periodTo });
      return inputs.filter(item => atEnd.get(item.relationshipId)?.state === 'active').map(item => ({ relationshipId: item.relationshipId, personId: item.personId }));
    }
    const employed = await employedIn(ctx, inputs.map(item => item.relationshipId), scope.periodFrom, scope.periodTo);
    return inputs.filter(item => employed.has(item.relationshipId)).map(item => ({ relationshipId: item.relationshipId, personId: item.personId }));
  },
  readiness: async () => ({ state: 'ready' }),
  async collect(ctx, scope, relationships) {
    const wanted = new Map(relationships.map(item => [item.relationshipId, item.personId]));
    const inputs = await payrollInputs(ctx, { legalEntityId: scope.legalEntityId, payScheduleId: scope.payScheduleId, from: scope.periodFrom, to: scope.periodTo });
    const facts: InputFactDraft[] = [];
    const readings: TimelineReading<unknown>[] = [];
    const rows: string[] = [];
    for (const item of inputs) {
      const personId = wanted.get(item.relationshipId);
      if (!personId) continue;
      for (const segment of item.segments) {
        facts.push({
          relationshipId: item.relationshipId,
          personId,
          factType: 'pay.base_segment',
          quantity: String(segment.days),
          unit: 'days',
          from: segment.from,
          to: segment.to,
          detail: { rateAmount: segment.amount, rateCurrency: segment.currency, rateUnit: segment.payUnit, unitDescription: segment.unitDescription },
          sourceRef: segment.rowId,
        });
        rows.push(`${segment.rowId}:${segment.from}:${segment.to}`);
      }
      readings.push(...item.readings);
    }
    const watches = [
      { stream: classificationStream.name, subjectId: scope.legalEntityId },
      ...relationships.map(item => ({ stream: collectiveAdjustmentStream.name, subjectId: item.relationshipId })),
    ];
    return { facts, readings, watches, revision: revisionOf(rows.sort()) };
  },
});

const peopleSource = defineInputSource({
  id: 'people',
  labelKey: 'huvela.payroll.sources.people',
  factTypes: [{ type: 'people.employment', labelKey: 'huvela.payroll.fact_types.people_employment', unit: 'none', mapped: false }],
  streams: [],
  readiness: async () => ({ state: 'ready' }),
  async collect(ctx, scope, relationships) {
    const ids = relationships.map(item => item.relationshipId);
    const found = await factsMany(ctx, { relationshipIds: ids, date: scope.periodTo, groups: ['status', 'contract_terms'] });
    const traits = await traitsMany(ctx, { relationshipIds: ids, date: scope.periodTo });
    const atStart = await statuses(ctx, { relationshipIds: ids, date: scope.periodFrom });
    const atEnd = await statuses(ctx, { relationshipIds: ids, date: scope.periodTo });
    const facts: InputFactDraft[] = [];
    const readings: TimelineReading<unknown>[] = [];
    const revisions: string[] = [];
    for (const item of relationships) {
      const view = found.get(item.relationshipId);
      if (!view) continue;
      const first = atStart.get(item.relationshipId);
      const last = atEnd.get(item.relationshipId);
      const start = last?.state === 'active' ? last.from : first?.state === 'active' ? first.from : null;
      const end = last?.state === 'active' ? last.to : last?.state === 'ended' && last.from ? LocalDate.addDays(last.from, -1) : null;
      facts.push({
        relationshipId: item.relationshipId,
        personId: item.personId,
        factType: 'people.employment',
        detail: {
          registrationNumber: view.registrationNumber,
          category: traits.get(item.relationshipId)?.category ?? null,
          kind: view.kind,
          start,
          end,
        },
      });
      for (const reading of Object.values(view.groups)) if (reading.state !== 'not_applicable') readings.push(reading);
      revisions.push(`${item.relationshipId}:${view.registrationNumber ?? ''}:${Object.values(view.revisions).map(value => value ?? '').join(',')}`);
    }
    return { facts, readings, watches: [], revision: revisionOf(revisions.sort()) };
  },
});

export function register(): void {
  registerTime();
  registerTimeOff();
  registerInputSource(paySource);
  registerInputSource(peopleSource);
}
