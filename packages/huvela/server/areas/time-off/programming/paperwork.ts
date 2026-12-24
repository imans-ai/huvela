/**
 * The vacation's paperwork (ADR 0034), through the documents kernel: the agreement to the worker's
 * legal choices with the Acceptance that confirms them, and the vacation notice with its
 * acknowledgement. The Country Pack writes both texts; nothing carries an amount. A missing
 * acknowledgement never stops a vacation. Internal to the group: its commands call these after
 * their own authorization, with the documents kernel checking `huvela.documents.manage` for the
 * actor; a caller without it leaves the paperwork to HR (`issueVacationNotice`).
 */
import { requestAcceptance, storeDocument } from '../../../kernel/documents';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { facts as relationshipFactsView } from '../../people';
import { programmingKind } from './kinds';
import type { RenderedDocument, VacationDocumentFacts, VacationRules, WorkerChoice } from './ports';
import type { timeOffVacationPeriod, timeOffVacationProgramming } from './schema';

export const MANAGE_DOCUMENTS = 'huvela.documents.manage';

/** Document types the group stores under (its starter Catalog items, `./defaults.ts`). */
export const NOTICE_TYPE = 'vacation_notice';
export const AGREEMENT_TYPE = 'vacation_agreement';

type ProgrammingRow = typeof timeOffVacationProgramming.$inferSelect;
type PeriodRow = typeof timeOffVacationPeriod.$inferSelect;

/** Whether the actor can produce the documents now (else HR issues them later). */
export const canProduceDocuments = (ctx: CommandContext) => ctx.can(MANAGE_DOCUMENTS);

/** What both documents state, from the programming, its periods and its lot. */
export async function documentFacts(ctx: CommandContext, input: {
  row: ProgrammingRow;
  periods: readonly PeriodRow[];
  acquisition: { from: LocalDate; to: LocalDate } | null;
  choices: readonly WorkerChoice[];
  noticeOn: LocalDate;
}): Promise<VacationDocumentFacts> {
  const { row } = input;
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const names = await people(ctx).displayNames(ctx, { personIds: [row.personId], purpose: 'formal' });
  const view = await relationshipFactsView(ctx, { relationshipId: row.relationshipId, date: input.noticeOn, groups: [] });
  const sorted = [...input.periods].sort((a, b) => a.sequence - b.sequence);
  const last = sorted.at(-1);
  return {
    regimeCode: row.regimeCode,
    employerName: entity.legalName,
    personName: names.get(row.personId) ?? '',
    registrationNumber: view.registrationNumber,
    acquisition: input.acquisition,
    periods: sorted.map(period => ({ startsOn: period.startsOn, endsOn: period.endsOn, days: period.days })),
    returnOn: last ? LocalDate.addDays(last.endsOn, 1) : input.noticeOn,
    soldDays: row.soldDays,
    soldWithPeriod: row.soldWithPeriod,
    thirteenthAdvance: row.thirteenthAdvance,
    noticeOn: input.noticeOn,
    choices: input.choices,
  };
}

async function store(ctx: CommandContext, row: ProgrammingRow, type: string, rendered: RenderedDocument): Promise<Id> {
  const stored = await storeDocument(ctx, {
    type,
    personId: row.personId,
    relationshipId: row.relationshipId,
    legalEntityId: row.legalEntityId,
    subject: { kind: programmingKind, id: row.id },
    dataClass: 'time',
    title: rendered.title,
    file: { name: rendered.fileName, bytes: new TextEncoder().encode(rendered.html), generated: 'text/html' },
  });
  return stored.id;
}

/** A one-line summary of what the worker agrees to: the exact periods and days. */
export function agreedValue(facts: VacationDocumentFacts): string {
  const periods = facts.periods.map(period => `${period.startsOn}/${period.endsOn}`).join(', ');
  return [periods, facts.soldDays > 0 ? `sold:${facts.soldDays}` : null, facts.choices.includes('short_notice') ? `notice:${facts.noticeOn}` : null]
    .filter((part): part is string => part !== null)
    .join('; ');
}

/** Stores the agreement and asks the worker's Acceptance of it; returns both ids. */
export async function askChoicesAcceptance(ctx: CommandContext, rules: VacationRules, row: ProgrammingRow, facts: VacationDocumentFacts): Promise<{ documentId: Id; acceptanceId: Id }> {
  const documentId = await store(ctx, row, AGREEMENT_TYPE, rules.choicesAgreement(facts));
  const request = await requestAcceptance(ctx, {
    documentId,
    personId: row.personId,
    relationshipId: row.relationshipId,
    level: 'acknowledgement',
    agreedValue: agreedValue(facts),
    subject: { kind: programmingKind, id: row.id },
  });
  return { documentId, acceptanceId: request.id };
}

/** Stores the vacation notice and asks for its acknowledgement; returns both ids. */
export async function issueNotice(ctx: CommandContext, rules: VacationRules, row: ProgrammingRow, facts: VacationDocumentFacts): Promise<{ documentId: Id; acceptanceId: Id }> {
  const documentId = await store(ctx, row, NOTICE_TYPE, rules.notice(facts));
  const request = await requestAcceptance(ctx, {
    documentId,
    personId: row.personId,
    relationshipId: row.relationshipId,
    level: 'acknowledgement',
    subject: { kind: programmingKind, id: row.id },
  });
  return { documentId, acceptanceId: request.id };
}
