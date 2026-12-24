/**
 * The `formalities` group's Agenda Source (ADR 0033): every Formality with a due date in the window
 * is a deadline on the DP calendar, authoritative (time off owns its completion and evidence; the
 * agenda never marks it). The agenda applies access before counting: a step whose code reveals
 * health is `health_occupational`, and a reader without the class sees the date, the Legal Entity
 * and "restricted item".
 */
import { and, eq, gte, inArray, lte } from 'drizzle-orm';
import type { AgendaFamilyCode, AgendaItem, AgendaSourceDefinition, Completion } from '../../../kernel/agenda';
import type { OperationContext } from '../../../kernel/http';
import { FORMALITIES_PAGE, absencePage } from './kinds';
import { formalityCompleter } from './ports';
import { type FormalityRow, timeOffFormality } from './schema';

/** The Agenda Family of time off, whose Responsibility Matrix row answers for these steps. */
export const FORMALITY_FAMILY = 'time_off' satisfies AgendaFamilyCode;

const completionOf = (row: FormalityRow): Completion => {
  if (row.state === 'done') return 'done';
  if (row.state === 'waived') return 'waived';
  if (row.state === 'not_applicable') return 'not_applicable';
  return 'open';
};

function itemOf(row: FormalityRow & { dueOn: NonNullable<FormalityRow['dueOn']> }): AgendaItem {
  const completer = formalityCompleter(row.code);
  return {
    key: `time-off.formality:${row.id}`,
    family: FORMALITY_FAMILY,
    kind: 'deadline',
    titleKey: `huvela.time_off.formalities.codes.${row.code}`,
    legalEntityId: row.legalEntityId,
    subject: row.absenceId
      ? { kind: 'time_off_absence', id: row.absenceId, personId: row.personId, relationshipId: row.relationshipId }
      : null,
    due: row.dueOn,
    explanation: { ruleKey: `huvela.time_off.formalities.due_rules.${row.dueExplanation.rule === 'none' ? 'none' : row.dueExplanation.rule.split(':')[0] ?? 'none'}` },
    completion: completionOf(row),
    evidence: row.state === 'done'
      ? {
          kind: row.completion === 'authoritative' ? (completer?.module ?? 'time-off') : 'recorded_locally',
          ref: row.evidenceReference ?? row.evidenceDocumentId ?? row.id,
          label: row.completion === 'authoritative' ? 'huvela.time_off.formalities.completion.authoritative' : 'huvela.time_off.formalities.completion.recorded_locally',
          link: row.absenceId ? absencePage(row.absenceId) : null,
        }
      : null,
    link: row.absenceId ? absencePage(row.absenceId) : FORMALITIES_PAGE,
    dataClass: row.sensitive ? 'health_occupational' : 'time',
    statutory: true,
  };
}

export const formalitiesAgendaSource: AgendaSourceDefinition = {
  code: 'time-off.formalities',
  area: 'time-off',
  families: [FORMALITY_FAMILY],
  authoritative: true,
  async items(ctx: OperationContext, query) {
    if (query.legalEntityIds.length === 0) return { status: 'answered', items: [] };
    const rows = await ctx.tx.select().from(timeOffFormality).where(and(
      eq(timeOffFormality.organizationId, ctx.organization.id),
      inArray(timeOffFormality.legalEntityId, [...query.legalEntityIds]),
      inArray(timeOffFormality.state, ['open', 'needs_rework', 'done', 'waived']),
      gte(timeOffFormality.dueOn, query.from),
      lte(timeOffFormality.dueOn, query.to),
    ));
    const items = rows.flatMap(row => (row.dueOn === null ? [] : [itemOf({ ...row, dueOn: row.dueOn })]));
    return { status: 'answered', items };
  },
};
