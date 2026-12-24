import { and, eq, lte, gte, sql } from 'drizzle-orm';
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import { accessContext, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { capability, portFor } from '../../../kernel/country';
import { storeDocumentFor } from '../../../kernel/documents';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { people, relationshipFacts } from '../../../kernel/people-port';
import { activeOnly } from '../../../kernel/privacy';
import { Money, type MoneyJson } from '../../../kernel/quantities';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { relationshipKind } from '../../people';
import { award, awardRun } from '../variable/schema';
import { refuseChoice } from './domain/choice';
import { MANAGE_CHOICES } from './programs';
import { type RewardFixedAmount, benefitCost, rewardPay, rewardPayBasisPort } from './ports';
import { rewardStatement } from './schema';

export const TOTAL_REWARD_PERMISSION = 'huvela.total_reward.view_own';
export const statementKind = defineSubjectKind('total_reward_statement');

const subject = pgTable('reward_subject', {
  id: uuid('id'),
  personId: uuid('person_id'),
  legalEntityId: uuid('legal_entity_id'),
});

interface RewardLine extends MoneyJson {
  readonly kind: 'base' | 'fixed' | 'thirteenth' | 'vacation_premium' | 'benefit' | 'variable';
  readonly source: 'contract' | 'estimated' | 'target' | 'actual';
  readonly benefitSource?: 'law' | 'collective_clause' | 'policy' | 'contract';
  readonly name?: string;
  readonly names?: Readonly<Record<string, string>>;
  readonly labelKey?: string;
}

interface RewardRow {
  readonly relationshipId: Id;
  readonly employer: string;
  readonly lines: readonly RewardLine[];
  readonly contractualComplete: boolean;
  readonly benefits: 'known' | 'partial' | 'unsupported';
  readonly actualAwards?: readonly RewardLine[];
}

export interface TotalRewardStatement {
  readonly on: LocalDate;
  readonly rows: readonly RewardRow[];
}

type RewardScope = { relationshipId?: Id; asOf?: LocalDate; period?: { from: LocalDate; to: LocalDate }; self?: boolean };

async function readReward(ctx: OperationContext, input: RewardScope): Promise<TotalRewardStatement> {
  const access = await accessContext(ctx);
  const on = input.asOf ? LocalDate.parse(input.asOf) : access.today;
  const period = input.period ? { from: LocalDate.parse(input.period.from), to: LocalDate.parse(input.period.to) } : undefined;
  if (period && (period.from > period.to || period.to > access.today)) refuseChoice('invalid_reward_period', 'invalid_input');
  const self = input.self === true;
  const relationships = input.relationshipId
    ? await relationshipFacts(ctx, { relationshipIds: [input.relationshipId], on })
    : access.personId && access.stage === 'worker'
      ? await people(ctx).relationshipsOf(ctx, { personId: access.personId, on })
      : [];
  const rows = await readWithAccess<{ id: Id; reward: RewardRow; actualAwards?: RewardLine[] }>(ctx, {
    capability: self ? TOTAL_REWARD_PERMISSION : MANAGE_CHOICES,
    selfOnly: self,
    subjectKind: relationshipKind,
    subject: { person: subject.personId, relationship: subject.id, legalEntity: subject.legalEntityId },
    tables: [],
    fields: { reward: ['compensation'], actualAwards: ['compensation', 'payroll_financial'] },
    async query({ where, select }) {
      if (!relationships.length) return [];
      const values = sql.join(relationships.map(row => sql`(${row.relationshipId}::uuid, ${row.personId}::uuid, ${row.legalEntityId}::uuid)`), sql`, `);
      const result = await ctx.tx.execute(sql`select "id", "legal_entity_id" as "legalEntityId", ${select.accessRules} as "accessRules", "person_id" as "accessPersonId" from (values ${values}) as "reward_subject"("id", "person_id", "legal_entity_id") where ${where} order by "id"`);
      type Allowed = { id: Id; legalEntityId: Id; accessRules: string[]; accessPersonId: Id };
      const allowed = (Array.isArray(result) ? result : (result as unknown as { rows: unknown[] }).rows) as Allowed[];
      if (!allowed.length) return [];
      const relationshipIds = allowed.map(row => row.id);
      const employment = new Map((await relationshipFacts(ctx, { relationshipIds, on })).map(facts => [facts.relationshipId, facts.kind]));
      const pay = await rewardPay()?.(ctx, { relationshipIds, on });
      const costOf = benefitCost();
      const projected = [];
      for (const row of allowed) {
        const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
        const basis = capability(entity, rewardPayBasisPort, on).level === 'unsupported' ? null : portFor(entity, rewardPayBasisPort, on);
        const facts = pay?.get(row.id);
        const lines: RewardLine[] = [];
        let contractualComplete = facts?.fixedKnown === true && facts.base !== null;
        function add(kind: 'base' | 'fixed', value: RewardFixedAmount) {
          const annual = basis?.annualise(Money.parse(value.amount, value.currency), { unit: value.unit, relationshipKind: employment.get(row.id) ?? '', base: kind === 'base' });
          if (!annual) {
            contractualComplete = false;
            return;
          }
          const { name, names, labelKey } = value;
          lines.push({ kind, source: 'contract', ...annual.regular.toJSON(), ...(name ? { name } : {}), ...(names ? { names } : {}), ...(labelKey ? { labelKey } : {}) });
          if (annual.thirteenth) lines.push({ kind: 'thirteenth', source: 'estimated', ...annual.thirteenth.toJSON() });
          if (annual.vacationPremium) lines.push({ kind: 'vacation_premium', source: 'estimated', ...annual.vacationPremium.toJSON() });
        }
        if (facts?.base) add('base', facts.base);
        for (const fixed of facts?.fixed ?? []) add('fixed', fixed);
        const benefits = await costOf?.(ctx, { relationshipId: row.id, on });
        if (benefits && benefits.status !== 'unsupported') {
          for (const line of benefits.lines) {
            lines.push({ kind: 'benefit', source: line.source, name: line.name, ...(line.benefitSource ? { benefitSource: line.benefitSource } : {}), ...Money.parse(line.amount, line.currency).toJSON() });
          }
        }
        const whereAward = and(eq(award.organizationId, ctx.organization.id), eq(award.relationshipId, row.id), eq(award.legalEntityId, row.legalEntityId), eq(award.decision, 'approved'),
          activeOnly(ctx, { activity: 'compensation.variable_pay', person: award.personId, legalEntity: award.legalEntityId }));
        const variable = await ctx.tx.select({ target: award.snapshot, currency: award.currency, versionId: awardRun.versionId, amount: award.amount, settlement: award.settlement })
          .from(award).leftJoin(awardRun, and(eq(awardRun.organizationId, award.organizationId), eq(awardRun.id, award.runId)))
          .where(and(whereAward, period ? gte(award.paidOn, period.from) : lte(award.periodFrom, on), period ? lte(award.paidOn, period.to) : gte(award.periodTo, on)))
          .orderBy(award.payment, award.id);
        const targets = new Set<Id>();
        const actualAwards: RewardLine[] = [];
        for (const entry of variable) {
          if (period) {
            if (entry.settlement === 'paid' && entry.amount !== null) actualAwards.push({ kind: 'variable', source: 'actual', ...Money.parse(entry.amount, entry.currency).toJSON() });
          }
          else if (entry.versionId && entry.target?.target && !targets.has(entry.versionId)) {
            targets.add(entry.versionId);
            lines.push({ kind: 'variable', source: 'target', ...Money.parse(entry.target.target, entry.currency).toJSON() });
          }
        }
        const reward: RewardRow = { relationshipId: row.id, employer: entity.displayName, lines, contractualComplete, benefits: benefits?.status ?? 'unsupported' };
        projected.push({ ...row, reward, ...(period ? { actualAwards } : {}) });
      }
      return projected;
    },
  });
  return { on, rows: rows.flatMap(({ reward, actualAwards }) => reward ? [{ ...reward, ...(actualAwards ? { actualAwards } : {}) }] : []) };
}

export const myTotalReward = defineQuery('compensation.myTotalReward', (ctx, _input: Record<string, never>) => readReward(ctx, { self: true }));
export const totalReward = defineQuery('compensation.totalReward', (ctx, input: RewardScope & { relationshipId: Id }) => readReward(ctx, input));

const escaped = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export const generateStatements = defineCommand('compensation.generateStatements', async (ctx, input: RewardScope & { relationshipIds: Id[] }) => {
  if (!input.relationshipIds.length || input.relationshipIds.length > 100) refuseChoice('invalid_statement_population', 'invalid_input');
  const documents = [];
  for (const relationshipId of new Set(input.relationshipIds)) {
    const view = await totalReward(ctx, { ...input, relationshipId });
    const [row] = view.rows;
    if (!row) refuseChoice('statement_not_available', 'not_found');
    const [facts] = await relationshipFacts(ctx, { relationshipIds: [relationshipId], on: view.on });
    if (!facts) refuseChoice('statement_not_available', 'not_found');
    const htmlLines = (lines: readonly RewardLine[]) => lines.map(line => `<li>${escaped(line.name ?? line.kind)}: ${escaped(line.amount)} ${escaped(line.currency)} (${line.source}${line.benefitSource ? `, ${line.benefitSource}` : ''})</li>`).join('');
    const body = `<h1>Total Reward Statement</h1><p>${escaped(row.employer)} · ${view.on}</p><h2>Current annual package</h2><ul>${htmlLines(row.lines)}</ul>${row.contractualComplete ? '' : '<p>Contractual pay is incomplete.</p>'}${row.benefits === 'known' ? '' : '<p>Some benefit values are unavailable.</p>'}${input.period ? `<h2>Recorded paid awards</h2><p>${LocalDate.parse(input.period.from)} – ${LocalDate.parse(input.period.to)}</p>${row.actualAwards ? `<ul>${htmlLines(row.actualAwards)}</ul>` : '<p>Paid awards unavailable.</p>'}<p>Payroll actuals unavailable.</p>` : ''}`;
    const document = await storeDocumentFor(ctx, { type: 'other', title: 'Total Reward Statement', personId: facts.personId, relationshipId, legalEntityId: facts.legalEntityId,
      dataClass: row.actualAwards?.length ? 'payroll_financial' : 'compensation',
      file: { name: 'total-reward.html', bytes: new TextEncoder().encode(body), generated: 'text/html' } });
    const [snapshot] = await ctx.tx.insert(rewardStatement).values({ organizationId: ctx.organization.id, relationshipId, personId: facts.personId,
      legalEntityId: facts.legalEntityId, on: view.on, documentId: document.id }).returning();
    await recordAuditEvent(ctx, { action: 'compensation.total_reward.generated', subject: { kind: statementKind, id: snapshot!.id,
      personId: facts.personId, legalEntityId: facts.legalEntityId, employmentRelationshipId: relationshipId },
    changes: [{ table: rewardStatement, id: snapshot!.id, fields: [rewardStatement.documentId, rewardStatement.on] }] });
    documents.push({ id: document.id, relationshipId, on: view.on });
  }
  return documents;
});
