/**
 * Operation group `register`'s part of the `obligations` area's demo: Grupo Taruvel's obligations
 * for the last months, through the group's own write paths (the demo loader holds no Grant, so
 * obligations about a person are reconciled and delivered through the internal writes the commands
 * use after their access check). Nothing is ever transmitted; receipts use an obviously fictional
 * format (`DEMO-…`); the accounting office is the fictional "Contábil Aroeira".
 *
 * - The register starts two months before the anchor at every Legal Entity: the recurring
 *   obligations of those months, this month and the next are opened (Lisbon, on the `generic`
 *   pack, has only the Organization's own).
 * - The story's people facts are reconciled: the admissions, terminations and ends of term from
 *   then on open their filings and duties. The admission of the recent hire on trial, 35 days ago,
 *   is left undelivered: it is overdue.
 * - Two months ago at Taruvel Indústria: everything delivered, the eSocial closing and the
 *   DCTFWeb with the authority's receipt. Last month: the FGTS deposit delivered on the office's
 *   word only (the payment proof is missing, so it is not done), the eSocial closing with its
 *   receipt.
 * - The Organization's monthly duty waived last month at Taruvel Logística; Lisbon's holiday map
 *   found not to apply last month.
 */
import { and, eq } from 'drizzle-orm';
import type { DemoStory } from '../../../demo';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { monthOf } from '../definitions/domain/definitions';
import { type RecordAttemptInput, writeAttempt, writeClosure } from './commands';
import { reconcileFacts } from './opening';
import { PEOPLE_PRODUCER, relationshipFacts } from './people-producer';
import { obligationsObligation } from './schema';
import { startGeneration } from './work';

const OFFICE = 'Contábil Aroeira';

type ObligationRow = typeof obligationsObligation.$inferSelect;

async function find(ctx: CommandContext, input: { legalEntityId: Id; code: string; period?: string; relationshipId?: Id }): Promise<ObligationRow | null> {
  const rows = await ctx.tx.select().from(obligationsObligation)
    .where(and(
      eq(obligationsObligation.organizationId, ctx.organization.id),
      eq(obligationsObligation.legalEntityId, input.legalEntityId),
      eq(obligationsObligation.definitionCode, input.code),
    ));
  return rows.find(row => row.state !== 'cancelled'
    && (input.period === undefined || row.periodReference === input.period)
    && (input.relationshipId === undefined || row.relationshipId === input.relationshipId)) ?? null;
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const today = story.anchor;
    const from = LocalDate.addMonths(LocalDate.startOfMonth(today), -2);
    await startGeneration(ctx, { from });

    // The people facts of the story from the register's start on (the history before it opens nothing).
    for (const relationship of story.relationships) {
      const recent = LocalDate.compare(relationship.start, from) >= 0 || (relationship.end !== null && LocalDate.compare(relationship.end, from) >= 0);
      if (!recent) continue;
      await reconcileFacts(ctx, { producer: PEOPLE_PRODUCER, reports: await relationshipFacts(ctx, { personId: relationship.personId, relationshipId: relationship.id }) });
    }

    // Nothing is recorded after the anchor: a delivery due later is dated the anchor.
    const deliver = async (row: ObligationRow | null, input: Omit<RecordAttemptInput, 'obligationId' | 'deliveredOn'> & { daysBefore: number }) => {
      if (!row || LocalDate.compare(row.dueOn, LocalDate.addDays(today, 10)) > 0) return;
      const { daysBefore, ...evidence } = input;
      await writeAttempt(ctx, row, { ...evidence, deliveredOn: LocalDate.min(LocalDate.addDays(row.dueOn, -daysBefore), today) });
    };
    const industria = story.legalEntity('legal-entity:taruvel-industria').id;
    const logistica = story.legalEntity('legal-entity:taruvel-logistica').id;
    const europa = story.legalEntity('legal-entity:taruvel-europa').id;
    const twoMonthsAgo = monthOf(from).reference;
    const lastMonth = monthOf(LocalDate.addMonths(from, 1)).reference;

    // Two months ago at Taruvel Indústria: all delivered.
    await deliver(await find(ctx, { legalEntityId: industria, code: 'br.periodic_closing', period: twoMonthsAgo }), { level: 'receipt', receipt: 'DEMO-1.2.0000000000000000101', onBehalfOf: OFFICE, daysBefore: 2 });
    await deliver(await find(ctx, { legalEntityId: industria, code: 'br.dctfweb', period: twoMonthsAgo }), { level: 'receipt', receipt: 'DEMO-DCTF-2026-0001', onBehalfOf: OFFICE, daysBefore: 5 });
    await deliver(await find(ctx, { legalEntityId: industria, code: 'br.efd_reinf', period: twoMonthsAgo }), { level: 'receipt', receipt: 'DEMO-REINF-2026-0001', onBehalfOf: OFFICE, daysBefore: 1 });
    await deliver(await find(ctx, { legalEntityId: industria, code: 'br.fgts_monthly', period: twoMonthsAgo }), { level: 'claimed', note: 'Guia do FGTS Digital paga; comprovante a anexar', onBehalfOf: OFFICE, daysBefore: 1 });
    await deliver(await find(ctx, { legalEntityId: industria, code: 'org.insumos_contabilidade', period: twoMonthsAgo }), { level: 'claimed', note: 'Planilha enviada por e-mail', daysBefore: 1 });

    // Last month: the FGTS deposit on the office's word only, the eSocial closing with its receipt.
    await deliver(await find(ctx, { legalEntityId: industria, code: 'br.fgts_monthly', period: lastMonth }), { level: 'claimed', note: 'Contabilidade informou o recolhimento por e-mail', onBehalfOf: OFFICE, daysBefore: 1 });
    await deliver(await find(ctx, { legalEntityId: industria, code: 'br.periodic_closing', period: lastMonth }), { level: 'receipt', receipt: 'DEMO-1.2.0000000000000000102', onBehalfOf: OFFICE, daysBefore: 3 });

    // The Organization's own duties closed by hand.
    const inputs = await find(ctx, { legalEntityId: logistica, code: 'org.insumos_contabilidade', period: lastMonth });
    if (inputs?.state === 'open') await writeClosure(ctx, inputs, { closure: 'waived', reason: 'Folha do período sem variáveis; a contabilidade dispensou o envio' });
    const holidays = await find(ctx, { legalEntityId: europa, code: 'org.mapa_ferias_lisboa', period: lastMonth });
    if (holidays?.state === 'open') await writeClosure(ctx, holidays, { closure: 'not_applicable', reason: 'Sem férias marcadas no mês' });

    // Admissions of the last months delivered by the office, except the recent hire on trial (overdue).
    const trial = story.relationship('relationship:recent-hire-on-trial');
    for (const relationship of story.relationships) {
      if (relationship.id === trial.id || LocalDate.compare(relationship.start, from) < 0 || LocalDate.compare(relationship.start, today) > 0) continue;
      const admission = await find(ctx, { legalEntityId: relationship.legalEntityId, code: 'br.admission_filing', relationshipId: relationship.id });
      await deliver(admission, { level: 'receipt', receipt: `DEMO-1.1.2200.${relationship.id.slice(0, 8)}`, onBehalfOf: OFFICE, daysBefore: 1 });
    }
  },
};
