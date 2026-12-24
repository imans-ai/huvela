import { createHash } from 'node:crypto';
import { and, eq, gte, lte, or, sql } from 'drizzle-orm';
import { readAggregate } from '../../../../kernel/access';
import { recordAuditEvent } from '../../../../kernel/audit';
import { minimumOf } from '../../../../kernel/disclosure';
import type { CommandContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { Money } from '../../../../kernel/quantities';
import type { LocalDate } from '../../../../kernel/time';
import { relationshipKind } from '../../relationships/core/kinds';
import { traitsMany } from '../../relationships/core/reads';
import { peopleRelationship as relationship } from '../../relationships/core/schema';
import { civilIdentityTimeline } from '../persons/civil-identity';
import { type EquityCell, type EquitySex, payEquityCells } from './domain/pay-equity';
import { refuse } from './errors';
import { protectedReleaseKind } from './kinds';
import { peoplePayEquityRelease as ledger } from './schema';

export interface PayEquityAggregateInput {
  readonly purpose: 'pay_equity';
  readonly legalEntityId: Id;
  readonly on: LocalDate;
  readonly dimension: 'sex_in_documents';
  readonly currency: string;
  readonly minimum?: number;
  readonly reference: EquitySex;
  readonly rows: readonly { relationshipId: Id; cohortKey: string; factorKey: string | null; amount: string }[];
}

export interface PayEquityAggregateView {
  readonly id: Id;
  readonly minimum: number;
  readonly populationHash: string;
  readonly count: number;
  readonly cells: readonly EquityCell[];
}

const hash = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex');

/** Only this purpose joins civil sex to pay. Other protected dimensions require their own approval. */
export async function payEquityAggregate(ctx: CommandContext, input: PayEquityAggregateInput): Promise<PayEquityAggregateView> {
  const minimum = minimumOf({ family: input.minimum === undefined ? 5 : 3, caller: input.minimum });
  if (input.dimension !== 'sex_in_documents' || !['female', 'male'].includes(input.reference)) throw refuse('invalid_input', 'unknown_dimension', ['dimension']);
  const values = new Map(input.rows.map(row => [row.relationshipId, row]));
  if (values.size !== input.rows.length) throw refuse('invalid_input', 'equity_population', ['rows']);
  const result = await readAggregate(ctx, {
    capability: 'huvela.pay_equity.run', scope: { legalEntityIds: [input.legalEntityId] }, classes: ['compensation'],
    subject: { legalEntity: relationship.legalEntityId, relationship: relationship.id, person: relationship.personId }, subjectKind: relationshipKind,
    describe: { purpose: 'pay_equity', dimension: input.dimension, on: input.on },
    async query({ where }) {
      const population = await ctx.tx.select({ id: relationship.id, personId: relationship.personId, start: relationship.startDate })
        .from(relationship).where(and(where, eq(relationship.organizationId, ctx.organization.id), eq(relationship.legalEntityId, input.legalEntityId),
          eq(relationship.kind, 'employee'), eq(relationship.recordState, 'confirmed'), lte(relationship.startDate, input.on),
          or(sql`${relationship.endDate} is null`, gte(relationship.endDate, input.on)))).orderBy(relationship.startDate, relationship.id);
      const traits = await traitsMany(ctx, { relationshipIds: population.map(item => item.id), date: input.on });
      const seen = new Set<Id>();
      const members = [];
      for (const item of population) {
        if (!traits.get(item.id)?.countsAsHeadcount || seen.has(item.personId)) continue;
        seen.add(item.personId);
        const row = values.get(item.id);
        if (row) members.push({ item, row });
      }
      const ids = members.map(({ item }) => item.personId).sort();
      const fingerprint = hash([input.legalEntityId, input.on, input.currency, input.reference, minimum, members.map(({ item, row }) => [item.id, row.cohortKey, row.factorKey, row.amount])]);
      // One Organization-wide lock and ledger prevent competing or cross-entity cuts of the same people.
      await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`people:pay-equity:${ctx.organization.id}`}, 0))`);
      const prior = await ctx.tx.select().from(ledger).where(eq(ledger.organizationId, ctx.organization.id));
      const existing = prior.find(row => row.fingerprint === fingerprint);
      if (existing) {
        await recordAuditEvent(ctx, { action: 'people.pay_equity_release.read', subject: { kind: protectedReleaseKind, id: existing.id, legalEntityId: input.legalEntityId } });
        return { id: existing.id, minimum, populationHash: hash(ids), count: ids.length, cells: existing.cells };
      }
      const current = new Set(ids);
      if (prior.some(row => row.members.some(id => current.has(id)))) {
        throw refuse('domain_rule_violated', 'equity_overlap', ['rows']);
      }
      const rows = await Promise.all(members.map(async ({ item, row }) => {
        const identity = await civilIdentityTimeline.at(ctx, { subjectId: item.personId, date: input.on });
        const sex = identity.state === 'known' ? identity.value.sex : null;
        const amount = Money.parse(row.amount, input.currency);
        if (!amount.isPositive()) throw refuse('invalid_input', 'equity_pay', ['rows']);
        return { id: item.personId, sex: sex === 'female' || sex === 'male' ? sex : null, group: row.cohortKey, band: row.factorKey, amount: row.amount };
      }));
      const cells = payEquityCells(rows, input.reference, input.currency, minimum);
      const [saved] = await ctx.tx.insert(ledger).values({ organizationId: ctx.organization.id, legalEntityId: input.legalEntityId, fingerprint, members: ids, cells }).returning({ id: ledger.id });
      await recordAuditEvent(ctx, { action: 'people.pay_equity_release.stored', subject: { kind: protectedReleaseKind, id: saved!.id, legalEntityId: input.legalEntityId },
        changes: [{ table: ledger, id: saved!.id, fields: [ledger.members, ledger.cells] }] });
      return { id: saved!.id, minimum, populationHash: hash(ids), count: ids.length, cells };
    },
  });
  return result.value;
}
