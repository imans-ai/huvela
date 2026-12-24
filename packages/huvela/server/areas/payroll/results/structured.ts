import { elementsForPayroll } from '../../pay';
import { authorize } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { codesOn } from '../engagements';
import { setContent } from '../inputs/collect';
import { refuse } from '../runs/errors';
import { contentHash } from '../runs/hash';
import type { RunRow } from '../runs/store';
import { decimal, reconcileLines } from './domain/reconciliation';
import type { ComparedValues, LineComparison, VarianceKind } from './schema';

export interface ReturnedLine {
  readonly legalEntityId: Id;
  readonly registrationNumber: string;
  readonly processorCode: string;
  readonly quantity?: string | null;
  readonly unit?: string | null;
  readonly amount?: string | null;
  readonly currency?: string | null;
  readonly from?: string | null;
  readonly to?: string | null;
  readonly originPeriod?: string | null;
}

export interface ControlTotal {
  readonly registrationNumber: string;
  readonly currency: string;
  readonly gross: string;
  readonly deductions: string;
  readonly net: string;
}

type Member = { relationshipId: Id; personId: Id };
type PlannedLine = Member & { key: string; elementId: Id; elementClass: string; restricted: boolean; values: ComparedValues };
interface PlannedVariance extends Member {
  kind: VarianceKind;
  comparison: LineComparison;
  restricted: boolean;
  mustReplace?: boolean;
}

const DECIMAL = /^-?\d{1,14}(?:\.\d{1,6})?$/;
const CURRENCY = /^[A-Z]{3}$/;
const classOf = (restricted: boolean) => restricted ? 'payroll_restricted' : 'payroll_financial';

function validateValues(row: ReturnedLine) {
  if ((row.quantity != null && (!DECIMAL.test(row.quantity) || !row.unit?.trim()))
    || (row.amount != null && (!DECIMAL.test(row.amount) || !CURRENCY.test(row.currency ?? '')))
    || (row.quantity == null && row.amount == null)
    || ((row.from != null || row.to != null) && (!LocalDate.is(row.from) || !LocalDate.is(row.to) || row.from > row.to))) {
    throw refuse('invalid_input', 'result_values', ['lines']);
  }
}

export async function resultPlanner(ctx: OperationContext, run: RunRow, inputSetId: Id) {
  const { facts, lines: sent } = await setContent(ctx, inputSetId);
  const codes = await codesOn(ctx, { engagementId: run.engagement.engagementId, date: run.periodFrom });
  const { elements } = await elementsForPayroll(ctx, { legalEntityId: run.legalEntityId, elementIds: [...new Set([...codes.keys(), ...sent.map(line => line.elementId)])], date: run.periodFrom });
  const byCode = new Map<string, Id[]>();
  for (const [id, code] of codes) byCode.set(code, [...(byCode.get(code) ?? []), id]);
  const members = new Map<Id, Member>();
  const registrations = new Map<string, Map<Id, Member>>();
  const factById = new Map(facts.map(fact => [fact.id, fact]));
  for (const { relationshipId, personId, factType, detail } of facts) {
    const member = { relationshipId, personId };
    members.set(relationshipId, member);
    if (factType !== 'people.employment' || typeof detail.registrationNumber !== 'string') continue;
    const group = registrations.get(detail.registrationNumber) ?? new Map();
    group.set(relationshipId, member);
    registrations.set(detail.registrationNumber, group);
  }
  const memberFor = (registrationNumber: string): Member => {
    const group = registrations.get(registrationNumber.trim());
    const member = group?.size === 1 ? group.values().next().value : undefined;
    if (!member) throw refuse('invalid_input', 'result_registration', ['lines']);
    return member;
  };
  const keyFor = (relationshipId: Id, elementId: Id, from?: string | null, to?: string | null, origin?: string | null) =>
    JSON.stringify([relationshipId, elementId, from ?? null, to ?? null, origin ?? null]);
  const authorised = new Set<string>();
  const differences = new Set<string>();
  const expected = sent.map((line) => {
    const key = keyFor(line.relationshipId, line.elementId, line.segmentFrom, line.segmentTo, line.originPeriod);
    const fact = line.factId ? factById.get(line.factId) : undefined;
    const element = elements.get(line.elementId);
    if (typeof fact?.detail.authorisationId === 'string' || typeof line.derivation.authorisationId === 'string') authorised.add(key);
    if (line.derivation.kind === 'benefit_difference' || line.derivation.kind === 'benefit_contribution') {
      differences.add(key);
    }
    if (line.derivation.kind === 'benefit_difference') {
      authorised.add(key); // A reviewed refund has no deduction authorisation; only the exact signed amount is accepted.
    }
    const values = { elementCode: element?.code ?? null, processorCode: codes.get(line.elementId) ?? null, quantity: line.quantity, unit: line.unit, amount: line.valueAmount, currency: line.valueCurrency };
    return { ...values, values, key, relationshipId: line.relationshipId, personId: line.personId, restricted: element?.kind === 'deduction' };
  });
  const resolve = (row: ReturnedLine): PlannedLine => {
    if (row.legalEntityId !== run.legalEntityId) throw refuse('invalid_input', 'result_entity', ['lines']);
    validateValues(row);
    const member = memberFor(row.registrationNumber);
    const ids = byCode.get(row.processorCode.trim());
    const elementId = ids?.length === 1 ? ids[0] : undefined;
    const element = elementId ? elements.get(elementId) : undefined;
    if (!elementId || !element) throw refuse('invalid_input', 'result_code_mapping', ['lines']);
    return {
      ...member, key: keyFor(member.relationshipId, elementId, row.from, row.to, row.originPeriod), elementId,
      elementClass: element.kind, restricted: element.kind === 'deduction',
      values: { elementCode: element.code, processorCode: row.processorCode.trim(), quantity: row.quantity ?? null,
        unit: row.quantity != null ? row.unit?.trim() ?? null : null, amount: row.amount ?? null, currency: row.amount != null ? row.currency ?? null : null },
    };
  };
  const authorizeLine = (line: Member & { restricted: boolean }, capability: 'huvela.payroll.exchange' | 'huvela.payroll.prepare') => authorize(ctx, {
    capability, subject: { personId: line.personId, relationshipId: line.relationshipId, legalEntityId: run.legalEntityId }, classes: [classOf(line.restricted)],
  });
  return {
    resolve, authorizeLine, memberFor,
    mappingVersion: contentHash([...codes].sort(([a], [b]) => a.localeCompare(b))),
    reconcile(lines: readonly PlannedLine[], totals: readonly ControlTotal[]): PlannedVariance[] {
      const returned = lines.map(line => ({ ...line.values, ...line, processorOwned: line.elementClass === 'informative' || line.elementClass === 'employer_charge' }));
      const variances: PlannedVariance[] = reconcileLines(expected, returned).map(({ kind, sent, returned }) => {
        const member = sent ?? returned!;
        return { kind, relationshipId: member.relationshipId, personId: member.personId, restricted: member.restricted,
          mustReplace: differences.has(member.key), comparison: { sent: sent?.values ?? null, returned: returned?.values ?? null } };
      });
      const represented = new Set([...expected, ...lines].map(line => line.relationshipId));
      const returnedMembers = new Set(lines.map(line => line.relationshipId));
      for (const member of members.values()) {
        if (!returnedMembers.has(member.relationshipId) && !represented.has(member.relationshipId)) {
          variances.push({ ...member, kind: 'missing', restricted: false, comparison: { sent: null, returned: null } });
        }
      }
      for (const line of lines) {
        if (line.elementClass === 'deduction' && !authorised.has(line.key)) {
          variances.push({ ...line, kind: 'unexpected', mustReplace: true, comparison: { sent: null, returned: line.values, issue: 'deduction_without_authorisation' } });
        }
      }
      const checked = new Set<string>();
      for (const total of totals) {
        const member = memberFor(total.registrationNumber);
        const key = JSON.stringify([member.relationshipId, total.currency]);
        if (checked.has(key) || !CURRENCY.test(total.currency) || ![total.gross, total.deductions, total.net].every(value => DECIMAL.test(value))) {
          throw refuse('invalid_input', 'result_values', ['totals']);
        }
        checked.add(key);
        const rows = lines.filter(line => line.relationshipId === member.relationshipId && line.values.currency === total.currency);
        const sum = (kind: string) => rows.filter(line => line.elementClass === kind).reduce((value, line) => value + decimal(line.values.amount ?? '0'), 0n);
        if (sum('earning') !== decimal(total.gross) || sum('deduction') !== decimal(total.deductions) || decimal(total.gross) - decimal(total.deductions) !== decimal(total.net)) {
          variances.push({ ...member, kind: 'amount_differs', restricted: true, mustReplace: true, comparison: { sent: null, returned: null, issue: 'control_totals' } });
        }
      }
      return variances;
    },
  };
}
