/**
 * The checks the `payroll` area registers itself, from its composition file. Another module adds
 * its own with `registerFindingCheck`. Huvela has no check for a deduction without an active
 * authorisation, a payment destination changed recently, a Pay Declaration not renewed, a lapsed
 * clause, or a floor below or in review.
 *
 * Never waivable: base pay unknown; a classification not approved where the pack requires it; an
 * unmapped fact; a currency mismatch; two sources contributing the same fact; the Input Set changed
 * since submission. Waivable: a source not ready; a missing Processor Code; a hire or end inside the
 * period without base pay segments; hand-off later than the cut-off. Warnings: a relationship with
 * no input; duplicate-looking entries.
 */
import { LocalDate, TimeZone, today } from '../../../../kernel/time';
import type { Id } from '../../../../kernel/ids';
import { canonicalJson } from '../../runs/domain/lifecycle';
import type { FindingCheck, FindingDraft } from '../ports';

const KEY = 'huvela.payroll.findings.checks';

const check = (id: string, rest: Omit<FindingCheck, 'id' | 'labelKey'>): FindingCheck => ({ id: `payroll.${id}`, labelKey: `${KEY}.${id}`, ...rest });

export const baseFindingChecks: readonly FindingCheck[] = [
  check('base_pay_unknown', {
    phase: 'before_handoff',
    severity: 'block',
    waivable: false,
    evaluate: (_ctx, { population, facts }) => population
      .filter(member => !facts.some(fact => fact.relationshipId === member.relationshipId && fact.factType === 'pay.base_segment'))
      .map(member => ({ key: `payroll.base_pay_unknown:${member.relationshipId}`, relationshipId: member.relationshipId, personId: member.personId, fingerprint: canonicalJson(['none', member.relationshipId]) })),
  }),
  check('classification_not_approved', {
    phase: 'before_handoff',
    severity: 'block',
    waivable: false,
    evaluate: (_ctx, { lines, elements, classificationRequired }) => {
      if (!classificationRequired) return [];
      const out: FindingDraft[] = [];
      for (const elementId of new Set(lines.map(line => line.elementId))) {
        const element = elements.get(elementId);
        const classification = element?.classification;
        const approved = classification && typeof classification === 'object' && classification.state === 'approved';
        if (approved) continue;
        out.push({ key: `payroll.classification_not_approved:${elementId}`, params: { element: element?.code ?? elementId }, fingerprint: canonicalJson([elementId, typeof classification === 'object' && classification ? classification.id : classification ?? 'missing']) });
      }
      return out;
    },
  }),
  check('unmapped_fact', {
    phase: 'before_handoff',
    severity: 'block',
    waivable: false,
    evaluate: (_ctx, { unmapped }) => [...new Map(unmapped.map(item => [`${item.factType}:${item.qualifier}`, item])).values()]
      .map(item => ({ key: `payroll.unmapped_fact:${item.factType}:${item.qualifier}`, params: { factType: item.factType }, fingerprint: canonicalJson([item.factType, item.qualifier]) })),
  }),
  check('currency_mismatch', {
    phase: 'before_handoff',
    severity: 'block',
    waivable: false,
    evaluate: (_ctx, { lines, facts, currency }) => {
      const wrong = new Map<Id, { relationshipId: Id; personId: Id }>();
      for (const line of lines) if (line.valueCurrency && line.valueCurrency !== currency) wrong.set(line.relationshipId, line);
      for (const fact of facts) {
        const rate = fact.detail.rateCurrency;
        if (typeof rate === 'string' && rate !== currency) wrong.set(fact.relationshipId, fact);
      }
      return [...wrong.values()].map(item => ({ key: `payroll.currency_mismatch:${item.relationshipId}`, relationshipId: item.relationshipId, personId: item.personId, fingerprint: canonicalJson([item.relationshipId, currency]) }));
    },
  }),
  check('duplicate_source_fact', {
    phase: 'before_handoff',
    severity: 'block',
    waivable: false,
    evaluate: (_ctx, { facts }) => {
      const seen = new Map<string, { relationshipId: Id; factType: string; sources: Set<string> }>();
      for (const fact of facts) {
        const key = `${fact.relationshipId}:${fact.factType}:${fact.qualifier}:${fact.segmentFrom ?? ''}`;
        const match = seen.get(key);
        if (match) match.sources.add(fact.source);
        else seen.set(key, { relationshipId: fact.relationshipId, factType: fact.factType, sources: new Set([fact.source]) });
      }
      return [...seen].filter(([, { sources }]) => sources.size > 1).map(([key, { relationshipId, factType, sources }]) => {
        return { key: `payroll.duplicate_source_fact:${key}`, relationshipId, params: { factType, sources: [...sources].sort().join(', ') }, fingerprint: canonicalJson([key, [...sources].sort()]) };
      });
    },
  }),
  check('changed_since_submission', {
    phase: 'before_handoff',
    severity: 'block',
    waivable: false,
    evaluate: (_ctx, { changedSinceSubmission }) => (changedSinceSubmission.length === 0 ? [] : [{ key: 'payroll.changed_since_submission', params: { sources: changedSinceSubmission.join(', ') }, fingerprint: canonicalJson(changedSinceSubmission) }]),
  }),
  check('source_not_ready', {
    phase: 'before_handoff',
    severity: 'block',
    waivable: true,
    evaluate: (_ctx, { readiness }) => [...readiness].flatMap(([source, state]) => (state.state === 'not_ready'
      ? [{ key: `payroll.source_not_ready:${source}`, params: { source, reason: state.reasonKey }, fingerprint: canonicalJson([source, state.reasonKey, state.relationshipIds ?? []]) }]
      : [])),
  }),
  check('missing_processor_code', {
    phase: 'before_handoff',
    severity: 'block',
    waivable: true,
    evaluate: (_ctx, { run, lines, elements, processorCodes }) => {
      if (run.engagement.kind !== 'external') return [];
      return [...new Set(lines.map(line => line.elementId))]
        .filter(elementId => !processorCodes.has(elementId))
        .map(elementId => ({ key: `payroll.missing_processor_code:${elementId}`, params: { element: elements.get(elementId)?.code ?? elementId }, fingerprint: canonicalJson([elementId, run.engagement.engagementId]) }));
    },
  }),
  check('segments_incomplete', {
    phase: 'before_handoff',
    severity: 'block',
    waivable: true,
    evaluate: (_ctx, { run, population, facts }) => {
      const out: FindingDraft[] = [];
      for (const member of population) {
        const employment = facts.find(fact => fact.relationshipId === member.relationshipId && fact.factType === 'people.employment');
        const segments = facts.filter(fact => fact.relationshipId === member.relationshipId && fact.factType === 'pay.base_segment');
        if (!employment || segments.length === 0) continue;
        const start = typeof employment.detail.start === 'string' ? employment.detail.start : null;
        const end = typeof employment.detail.end === 'string' ? employment.detail.end : null;
        const from = start && LocalDate.compare(start as LocalDate, run.periodFrom) > 0 ? start : run.periodFrom;
        const to = end && LocalDate.compare(end as LocalDate, run.periodTo) < 0 ? end : run.periodTo;
        const covered = segments.some(fact => fact.segmentFrom !== null && LocalDate.compare(fact.segmentFrom, from as LocalDate) <= 0)
          && segments.some(fact => fact.segmentTo !== null && LocalDate.compare(fact.segmentTo, to as LocalDate) >= 0);
        if (covered) continue;
        out.push({ key: `payroll.segments_incomplete:${member.relationshipId}`, relationshipId: member.relationshipId, personId: member.personId, fingerprint: canonicalJson([member.relationshipId, from, to, segments.map(fact => [fact.segmentFrom, fact.segmentTo])]) });
      }
      return out;
    },
  }),
  check('after_cut_off', {
    phase: 'before_handoff',
    severity: 'block',
    waivable: true,
    evaluate: (ctx, { run }) => {
      const now = today(ctx.clock, TimeZone.utc);
      return run.state === 'open' && LocalDate.compare(now, run.cutOff) > 0 && run.runKind === 'regular'
        ? [{ key: 'payroll.after_cut_off', params: { cutOff: run.cutOff }, fingerprint: canonicalJson([run.cutOff]) }]
        : [];
    },
  }),
  check('no_input', {
    phase: 'before_handoff',
    severity: 'warn',
    waivable: true,
    evaluate: (_ctx, { population, lines }) => population
      .filter(member => !lines.some(line => line.relationshipId === member.relationshipId))
      .map(member => ({ key: `payroll.no_input:${member.relationshipId}`, relationshipId: member.relationshipId, personId: member.personId, fingerprint: canonicalJson([member.relationshipId]) })),
  }),
  check('duplicate_entries', {
    phase: 'before_handoff',
    severity: 'warn',
    waivable: true,
    evaluate: (_ctx, { lines }) => {
      const groups = new Map<string, { relationshipId: Id; personId: Id; count: number }>();
      for (const line of lines.filter(item => item.entryId !== null)) {
        const key = `${line.relationshipId}:${line.elementId}:${line.quantity ?? ''}:${line.valueAmount ?? ''}`;
        const found = groups.get(key);
        groups.set(key, { relationshipId: line.relationshipId, personId: line.personId, count: (found?.count ?? 0) + 1 });
      }
      return [...groups].filter(([, group]) => group.count > 1)
        .map(([key, group]) => ({ key: `payroll.duplicate_entries:${key}`, relationshipId: group.relationshipId, personId: group.personId, params: { count: group.count }, fingerprint: canonicalJson(key) }));
    },
  }),
];
