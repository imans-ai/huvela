import { and, eq, getTableColumns, sql, type SQL } from 'drizzle-orm';
import { authorize, readWithAccess } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { arrangement } from '../arrangements';
import { actorId, relationshipSubject } from '../treatment/shared';
import { planVersion } from './plans';
import type { worktimeHourBankEntry, worktimeHourBankLot } from './schema';

export { actorId, relationshipSubject };

export function refusal(_group: 'bank', code: 'invalid_input' | 'domain_rule_violated' | 'no_access' | 'not_found', rule: string, field?: string) {
  const i18nKey = `huvela.worktime.bank.errors.${rule}`;
  return new HuvelaError(code, { i18nKey, message: `worktime bank: ${rule}`, details: field ? { rule, issues: [{ path: field.split('.'), code: rule, message: i18nKey }] } : { rule } });
}

export function cleanText(_group: 'bank', value: string | null | undefined, field: string, max = 2000) {
  const text = value?.trim();
  if (text && text.length > max) throw refusal('bank', 'invalid_input', 'text_too_long', field);
  return text || null;
}

type BankCapability = 'huvela.self.use' | 'huvela.team.use' | 'huvela.time.view' | 'huvela.hour_bank.adjust';

export async function authorizeTime(ctx: OperationContext, subject: Awaited<ReturnType<typeof relationshipSubject>>, capability: BankCapability) {
  await authorize(ctx, { capability, subject, classes: ['time'], selfOnly: capability === 'huvela.self.use' });
}

export async function readTimeRows<T extends { id: Id }>(ctx: OperationContext, input: {
  capability: BankCapability;
  subjectKind: string;
  table: typeof worktimeHourBankEntry | typeof worktimeHourBankLot;
  filter?: SQL;
  orderBy: SQL[];
  limit: number;
}) {
  const { table } = input;
  return readWithAccess<T>(ctx, {
    capability: input.capability,
    subjectKind: input.subjectKind,
    subject: { relationship: table.relationshipId, person: table.personId, legalEntity: table.legalEntityId },
    tables: table,
    selfOnly: input.capability === 'huvela.self.use',
    query: async ({ where, select }) => await ctx.tx.select({ ...getTableColumns(table), ...select }).from(table)
      .where(and(eq(table.organizationId, ctx.organization.id), input.filter, where))
      .orderBy(...input.orderBy).limit(input.limit) as unknown as T[],
  });
}

export async function enrolledPlan(ctx: OperationContext, input: Parameters<typeof arrangement>[1], legalEntityId?: Id) {
  const fact = await arrangement(ctx, input);
  if (!fact?.hourBankPlanVersionId) return null;
  const plan = await planVersion(ctx, fact.hourBankPlanVersionId, legalEntityId);
  if (!plan || plan.effectiveFrom > input.date) return null;
  const basis = fact.hourBankBasis;
  if (plan.modality === 'individual_agreement' && basis?.kind !== 'acceptance') return null;
  if (plan.modality === 'collective_agreement' && basis?.kind !== 'agreement_clause') return null;
  return plan;
}

/** Serializes all reservations and ledger writes for one relationship, including an empty ledger. */
export async function lockBank(ctx: OperationContext, relationshipId: Id) {
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`worktime.bank:${ctx.organization.id}:${relationshipId}`}, 0))`);
}
