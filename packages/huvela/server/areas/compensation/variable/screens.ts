import { z } from 'zod';
import { accessContext } from '../../../kernel/access';
import { defineCommand, defineQuery } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { relationshipPredicatesSchema } from '../../../kernel/people-port';
import { LocalDate, TimeZone, today } from '../../../kernel/time';
import { deliver, recordRecovery, recordSettlement, withdrawAward } from './delivery';
import { classifyNature, publishPlanVersion, recordResults, saveInstrument, saveOverride, savePlan } from './plans';
import { NATURES, PLAN_KINDS } from './ports';
import { awards, participation } from './reads';
import { adjustAward, calculateRun, submitRun } from './runs';
import { saveSpotBudget } from './spot';

const id = Id.schema;
const date = LocalDate.schema;
const text = z.string().trim().min(1).max(2000);
const decimal = z.string().regex(/^\d{1,18}(\.\d{1,4})?$/);
const series = z.record(z.string(), decimal);
const version = z.number().int().positive().optional();
const installment = z.number().int().positive();
const rule = z.object({
  code: text, weight: decimal, curve: z.array(z.object({ at: decimal, payout: decimal })).min(1).max(20),
  fallback: decimal.optional(), gate: decimal.optional(), category: text.optional(),
  scope: z.enum(['company', 'unit', 'individual']).optional(), source: z.enum(['manual', 'import', 'goals']).optional(),
});
const period = z.object({ from: date, to: date });
const shape = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('flat_amount'), amount: decimal.optional(), byGrade: series.optional(), byLevel: series.optional() }),
  z.object({ kind: z.literal('imported_amount') }),
  z.object({ kind: z.literal('target_x_curve'), cap: decimal, measures: z.array(rule).min(1).max(25) }),
  z.object({ kind: z.literal('pool_distribution'), amount: decimal, split: z.enum(['equal', 'reference_pay', 'target', 'grade_points']) }),
]);
const instrument = period.extend({ kind: z.enum(['joint_committee', 'collective_agreement']), parties: z.array(text).min(1).max(30), signedOn: date, rulesDocument: id, filingEvidence: id, unionRepresentative: text.optional(), unionNotice: z.object({ document: id, deadline: date }).optional(), clauseVersion: id.optional() });
const classification = z.object({ nature: z.enum(NATURES), ordinaryBar: text.optional(), superiorResult: text.optional(), liberality: text.optional(), evidence: id.optional() });

export const variableSearch = z.object({ planId: id.optional(), versionId: id.optional(), runId: id.optional(), spot: z.literal('true').transform(() => true).optional() });
export const variableNomination = z.object({ budgetId: id, relationshipId: id, nominatorRelationshipId: id, amount: decimal, reason: text, payment: date, payElementClass: text });
export const variableAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('plan'), id: id.optional(), name: text, legalEntityId: id, currency: z.string().length(3), kind: z.enum(PLAN_KINDS), payElementClass: text, version }),
  z.object({ action: z.literal('publish'), planId: id, instrumentId: id.optional(), classificationId: id.optional(), terms: z.object({ period, shape, eligibility: relationshipPredicatesSchema, payments: z.array(date).min(1).max(24), proration: z.enum(['none', 'days', 'months']), target: z.object({ amount: decimal.optional(), percent: decimal.optional(), byGrade: series.optional(), byLevel: series.optional() }).optional(), excludeLeavers: z.boolean().optional(), gradePoints: series.optional(), budget: decimal.optional() }) }),
  z.object({ action: z.literal('instrument'), planId: id, instrument }),
  z.object({ action: z.literal('classify'), planId: id, classification, on: date }),
  z.object({ action: z.literal('override'), planId: id, relationshipId: id, mode: z.enum(['include', 'exclude', 'target']), target: decimal.optional(), validFrom: date, validTo: date, reason: text }),
  z.object({ action: z.literal('results'), versionId: id, results: z.array(z.object({ measure: text, scopeRef: id, value: decimal.nullable(), source: z.enum(['manual', 'import']), evidence: text })).min(1).max(500) }),
  z.object({ action: z.literal('calculate'), versionId: id, installment }),
  z.object({ action: z.literal('adjust'), awardId: id, amount: decimal.nullable(), reason: text, version }),
  z.object({ action: z.literal('submit'), runId: id, version }),
  z.object({ action: z.literal('delivery'), runId: id, channel: z.enum(['payroll', 'export']) }),
  z.object({ action: z.literal('spot_delivery'), awardId: id, channel: z.enum(['payroll', 'export']) }),
  z.object({ action: z.literal('withdraw'), awardId: id, reason: text, version }),
  z.object({ action: z.literal('settlement'), awardId: id, confirmation: z.object({ state: z.enum(['unpaid', 'paid', 'reversed']), paidOn: date.optional(), evidence: text }).optional(), version }),
  z.object({ action: z.literal('history'), external: z.object({ legalEntityId: id, relationshipId: id, paidOn: date, evidence: text }) }),
  z.object({ action: z.literal('recovery'), awardId: id, amount: decimal, reason: text }),
  z.object({ action: z.literal('budget'), legalEntityId: id, unitId: id, currency: z.string().length(3), year: z.number().int(), amount: decimal, version }),
]);

/** Screen dispatch only. Every operation rechecks its own Grant and writes its own audit record. */
export const applyVariableAction = defineCommand('compensation.applyVariableAction', async (ctx, input: z.output<typeof variableAction>): Promise<unknown> => {
  const options = 'version' in input && input.version !== undefined ? { expectedVersion: input.version } : undefined;
  switch (input.action) {
    case 'plan': return savePlan(ctx, input, options);
    case 'publish': return publishPlanVersion(ctx, input);
    case 'instrument': return saveInstrument(ctx, { planId: input.planId, instrument: input.instrument });
    case 'classify': return classifyNature(ctx, input);
    case 'override': return saveOverride(ctx, input);
    case 'results': return recordResults(ctx, input);
    case 'calculate': return calculateRun(ctx, input);
    case 'adjust': return adjustAward(ctx, input, options);
    case 'submit': return submitRun(ctx, input, options);
    case 'delivery': return deliver(ctx, input);
    case 'spot_delivery': return deliver(ctx, input);
    case 'withdraw': return withdrawAward(ctx, input, options);
    case 'settlement': return recordSettlement(ctx, input, options);
    case 'history': return recordSettlement(ctx, input);
    case 'recovery': return recordRecovery(ctx, input);
    case 'budget': return saveSpotBudget(ctx, input, options);
  }
});

export const myVariable = defineQuery('compensation.myVariable', async (ctx, _input: Record<string, never>) => {
  const actor = await accessContext(ctx);
  const date = today(ctx.clock, TimeZone.utc);
  const rows = await awards(ctx, { self: true });
  const plans = (await Promise.all(actor.relationshipIds.map(relationshipId => participation(ctx, { relationshipId, date, self: true })))).flat();
  return { awards: rows, plans };
});
