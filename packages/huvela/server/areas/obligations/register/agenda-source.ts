/**
 * The register as the DP calendar's source (ADR 0033): one authoritative Agenda Source over the
 * Agenda Families the register owns, so the pack's non-authoritative statutory calendar is replaced
 * by the obligations themselves for those families. The source answers its items for a window and
 * never applies access or computes timing: the agenda does both, and its daily digest and
 * statutory-overdue notice tell the responsible of the Responsibility Matrix.
 *
 * Each Obligation in the window is an item linking to its page, with the owner's completion and
 * evidence: fulfilled is done; a delivery whose evidence falls short stays open, with the evidence
 * named, so "delivered without receipt" never reads as done. The months whose recurring
 * obligations are not opened yet (before the calendar is started, or beyond the generated months)
 * are answered from the definitions, under the same keys, linking to the worklist; once a month is
 * opened its rows answer instead.
 */
import { and, eq, gte, inArray, lte, ne } from 'drizzle-orm';
import type { AgendaFamilyCode, AgendaItem, AgendaSourceDefinition, Completion, SourceQuery } from '../../../kernel/agenda';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { definitionLabelKey } from '../definitions/domain/definitions';
import { obligationsDefinition } from '../definitions/schema';
import type { EvidenceLevel, ObligationState } from './domain/obligation';
import { OBLIGATIONS_PAGE, obligationPage } from './kinds';
import { type Spec, dueOf, periodSpecs } from './opening';
import { obligationsAttempt, obligationsObligation } from './schema';

export const AGENDA_SOURCE = 'obligations.register';

const completionOf = (state: ObligationState): Completion => {
  switch (state) {
    case 'fulfilled':
      return 'done';
    case 'waived':
      return 'waived';
    case 'not_applicable':
    case 'cancelled':
      return 'not_applicable';
    default:
      return 'open';
  }
};

const LEVEL_RANK: Readonly<Record<EvidenceLevel, number>> = { claimed: 0, document: 1, receipt: 2 };

const titleOf = (code: string, names: ReadonlyMap<string, string>, period: string | null): Pick<AgendaItem, 'titleKey' | 'params'> => {
  const labelKey = definitionLabelKey(code);
  if (labelKey) return { titleKey: labelKey, params: period ? { period } : {} };
  return { titleKey: 'huvela.obligations.register.agenda.organization_item', params: { name: names.get(code) ?? code, ...(period ? { period } : {}) } };
};

/** The items of the Obligations opened in the window. */
async function openedItems(ctx: OperationContext, query: SourceQuery, families: readonly string[], names: ReadonlyMap<string, string>): Promise<AgendaItem[]> {
  const rows = await ctx.tx.select().from(obligationsObligation)
    .where(and(
      eq(obligationsObligation.organizationId, ctx.organization.id),
      inArray(obligationsObligation.legalEntityId, [...query.legalEntityIds]),
      inArray(obligationsObligation.family, [...families]),
      gte(obligationsObligation.dueOn, query.from),
      lte(obligationsObligation.dueOn, query.to),
      ne(obligationsObligation.state, 'cancelled'),
    ));
  if (rows.length === 0) return [];
  const attempts = await ctx.tx.select({ obligationId: obligationsAttempt.obligationId, level: obligationsAttempt.level, receipt: obligationsAttempt.receipt, documentId: obligationsAttempt.documentId })
    .from(obligationsAttempt)
    .where(and(eq(obligationsAttempt.organizationId, ctx.organization.id), inArray(obligationsAttempt.obligationId, rows.map(row => row.id))));
  const best = new Map<Id, (typeof attempts)[number]>();
  for (const attempt of attempts) {
    const current = best.get(attempt.obligationId);
    if (!current || LEVEL_RANK[attempt.level] > LEVEL_RANK[current.level]) best.set(attempt.obligationId, attempt);
  }
  return rows.map((row): AgendaItem => {
    const attempt = best.get(row.id);
    return {
      key: row.occurrenceKey,
      family: row.family,
      kind: row.periodReference ? 'recurring_event' : 'deadline',
      ...titleOf(row.definitionCode, names, row.periodReference),
      legalEntityId: row.legalEntityId,
      subject: row.personId ? { kind: 'employment_relationship', id: row.relationshipId ?? row.personId, personId: row.personId, relationshipId: row.relationshipId } : null,
      due: row.dueOn,
      explanation: {
        ruleKey: 'huvela.obligations.register.agenda.explanation',
        params: row.dueExplanation.anchor ? { anchor: row.dueExplanation.anchor } : {},
        citation: row.dueExplanation.legalReference,
        unconfirmed: row.dueExplanation.unconfirmed,
        shiftedFrom: row.dueExplanation.start && row.dueExplanation.start !== row.dueOn ? row.dueExplanation.start : null,
      },
      completion: completionOf(row.state),
      evidence: attempt
        ? {
            kind: attempt.level === 'receipt' ? 'filing_receipt' : attempt.level === 'document' ? 'document' : 'note',
            ref: attempt.receipt ?? attempt.documentId ?? row.id,
            label: `huvela.obligations.register.evidence.${attempt.level}`,
            link: obligationPage(row.id),
          }
        : null,
      link: obligationPage(row.id),
      dataClass: row.personId ? 'employment' : null,
      statutory: row.definitionSource === 'pack',
    };
  });
}

/** How many months before the window a recurring obligation may have been generated and still fall due in it. */
const LOOKBACK_MONTHS = 3;

/** The months whose recurring obligations could fall due in the window. */
function monthsOf(query: SourceQuery): LocalDate[] {
  const months: LocalDate[] = [];
  for (let month = LocalDate.addMonths(LocalDate.startOfMonth(query.from), -LOOKBACK_MONTHS); LocalDate.compare(month, query.to) <= 0; month = LocalDate.addMonths(month, 1)) {
    months.push(month);
  }
  return months;
}

/** The items of recurring obligations not opened yet, from the definitions, under the keys they will open with. */
async function projectedItems(ctx: OperationContext, query: SourceQuery, families: readonly string[], names: ReadonlyMap<string, string>, opened: ReadonlySet<string>): Promise<AgendaItem[]> {
  const items: AgendaItem[] = [];
  for (const legalEntityId of query.legalEntityIds) {
    const specs: Spec[] = [];
    for (const month of monthsOf(query)) specs.push(...(await periodSpecs(ctx, legalEntityId, month)).filter(spec => families.includes(spec.definition.family)));
    if (specs.length === 0) continue;
    const held = new Set((await ctx.tx.select({ key: obligationsObligation.occurrenceKey }).from(obligationsObligation)
      .where(and(eq(obligationsObligation.organizationId, ctx.organization.id), inArray(obligationsObligation.occurrenceKey, specs.map(spec => spec.key))))).map(row => row.key));
    for (const spec of specs) {
      if (held.has(spec.key) || opened.has(spec.key)) continue;
      const due = await dueOf(ctx, spec);
      if (LocalDate.compare(due.dueOn, query.from) < 0 || LocalDate.compare(due.dueOn, query.to) > 0) continue;
      items.push({
        key: spec.key,
        family: spec.definition.family,
        kind: 'recurring_event',
        ...titleOf(spec.definition.code, names, spec.period?.reference ?? null),
        legalEntityId,
        subject: null,
        due: due.dueOn,
        explanation: {
          ruleKey: 'huvela.obligations.register.agenda.explanation',
          params: due.explanation.anchor ? { anchor: due.explanation.anchor } : {},
          citation: spec.definition.legalReference,
          unconfirmed: spec.definition.unconfirmed,
          shiftedFrom: due.explanation.start && due.explanation.start !== due.dueOn ? due.explanation.start : null,
        },
        completion: 'open',
        evidence: null,
        link: OBLIGATIONS_PAGE,
        dataClass: null,
        statutory: spec.definition.source === 'pack',
      });
    }
  }
  return items;
}

async function items(ctx: OperationContext, query: SourceQuery, families: readonly string[]): Promise<AgendaItem[]> {
  if (query.legalEntityIds.length === 0) return [];
  const names = new Map((await ctx.tx.select({ code: obligationsDefinition.code, name: obligationsDefinition.name }).from(obligationsDefinition)
    .where(eq(obligationsDefinition.organizationId, ctx.organization.id))).map(row => [row.code, row.name]));
  const opened = await openedItems(ctx, query, families, names);
  const projected = await projectedItems(ctx, query, families, names, new Set(opened.map(item => item.key)));
  return [...opened, ...projected];
}

let answered: readonly AgendaFamilyCode[] = [];

/** The Agenda Families the register answers, as composition registered them. */
export const answeredFamilies = (): readonly AgendaFamilyCode[] => answered;

/** The register's Agenda Source over the families it owns. */
export function agendaSourceOf(families: readonly AgendaFamilyCode[]): AgendaSourceDefinition {
  answered = [...new Set(families)];
  const own = answered;
  return {
    code: AGENDA_SOURCE,
    area: 'obligations',
    families: own,
    authoritative: true,
    async items(ctx, query) {
      return { status: 'answered', items: await items(ctx, query, own) };
    },
  };
}
