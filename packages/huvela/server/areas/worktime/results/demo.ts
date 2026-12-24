/**
 * Operation group `results`'s part of the `worktime` area's demo: results are never seeded, they
 * are computed. This part computes and stores, through the group's own `recompute`, the Day and
 * weekly Period Results of every relationship that has marks in the two weeks before the anchor
 * (the browser punches of the office and the plant clock's files, which `timeclock`'s demo
 * recorded), so that the worklists and the team board show the story's named irregularities as
 * findings: the forgotten exit (`odd_marks`), the double tap (`probable_duplicate`), days inside
 * and beyond the tolerance, and days without marks. Days after the anchor are computed when they
 * are read.
 *
 * Overtime Authorisations: the employee persona asks for an hour of overtime a day for two days
 * next week and their manager (the manager persona) approves it in the Inbox; the manager asks one
 * for another operator, which waits. Where a persona is not in force (a test that loads a few
 * seeds) the requests are not made.
 */
import { type DemoStory, asPersona } from '../../../demo';
import { decideCase } from '../../../kernel/approvals';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import { type Id, subjectKinds } from '../../../kernel/ids';
import type { StagedRow } from '../../../kernel/import';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { relationshipsIn } from '../../people';
import { punches } from '../../timeclock';
import { closedPeriodResultsSheet } from './closed-period-import';
import { writeOvertimeRequest } from './overtime';
import { recompute } from './store';

const REQUESTERS = ['huvela.self.use', 'huvela.overtime.request'] as const;

/** The story's Overtime Authorisations, asked and decided by the personas. */
async function overtime(ctx: CommandContext, story: DemoStory): Promise<void> {
  const employee = story.relationship('relationship:operator');
  const other = story.relationship('relationship:operator-2');
  const monday = LocalDate.addDays(story.anchor, 8 - LocalDate.dayOfWeek(story.anchor));
  const asked = await asPersona(ctx, { story, persona: 'employee', permissions: [...REQUESTERS] }, as => writeOvertimeRequest(as, {
    relationshipId: employee.id,
    from: monday,
    to: LocalDate.addDays(monday, 1),
    maxSeconds: 3600,
    reason: 'Fechamento do lote de exportação',
    newId: story.id('worktime:overtime:employee'),
  }));
  const caseId = asked?.approvalCaseId ?? null;
  if (caseId) {
    await asPersona(ctx, { story, persona: 'manager', permissions: ['huvela.self.use'] }, as => decideCase(as, { caseId, outcome: 'approved', comment: 'De acordo.' }));
  }
  await asPersona(ctx, { story, persona: 'manager', permissions: [...REQUESTERS, 'huvela.team.use'] }, as => writeOvertimeRequest(as, {
    relationshipId: other.id,
    from: LocalDate.addDays(monday, 2),
    to: LocalDate.addDays(monday, 4),
    maxSeconds: 2 * 3600,
    reason: 'Inventário trimestral da linha 2',
    newId: story.id('worktime:overtime:operator-2'),
  }));
  await asPersona(ctx, { story, persona: 'administrator', permissions: [...REQUESTERS, 'huvela.team.use'] }, as => writeOvertimeRequest(as, {
    relationshipId: story.relationship('relationship:people-payroll-coordinator').id,
    from: monday,
    to: LocalDate.addDays(monday, 1),
    maxSeconds: 3600,
    reason: 'Conferência dos lançamentos antes do fechamento da folha.',
    newId: story.id('worktime:overtime:people-payroll'),
  }));
}

/** The days before the anchor the demo computes. */
const DAYS = 14;

/** Import closed legacy months before the native Time Period Calendars begin. */
async function seedClosedHistory(ctx: CommandContext, story: DemoStory): Promise<void> {
  const cutoverDate = LocalDate.addMonths(LocalDate.startOfMonth(story.anchor), -1);
  const first = LocalDate.addMonths(cutoverDate, -13);
  const administrator = story.persona('administrator').personId;
  const cast = new Set(story.relationships.filter(row => !row.draft && row.kind === 'employee' && row.personId !== administrator
    && row.end === null && row.start <= first).slice(0, 40).map(row => row.id));
  const matches = await relationshipsIn(ctx, { reader: 'organization', on: first, legalEntityIds: story.legalEntities.map(row => row.id) });
  const workers = matches.filter(row => cast.has(row.id) && row.registrationNumber !== null);
  if (!workers.length) return;
  const entities = new Map<Id, Awaited<ReturnType<typeof getLegalEntity>>>();
  for (const { id } of story.legalEntities) entities.set(id, await getLegalEntity(ctx, { id }));
  const rows: StagedRow[] = [];
  for (let month = first; month < cutoverDate; month = LocalDate.addMonths(month, 1)) {
    for (const [index, worker] of workers.entries()) {
      const entity = entities.get(worker.legalEntityId);
      if (!entity) continue;
      rows.push({ line: rows.length + 2, fileName: 'worktime.closed-period-results.csv', values: {
        legal_entity_country: entity.country, legal_entity_tax_id: entity.taxId, registration_number: worker.registrationNumber,
        month, scheduled_seconds: 576000, worked_seconds: 540000 - 3600 * (index % 3), deficit_seconds: 36000, late_seconds: 3600, overtime_band_1: 7200,
      } });
    }
  }
  await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.time.close'] }, async (as) => {
    // Use the sheet's staging and the same audited commands in the demo transaction. Background
    // import jobs cannot read the uncommitted demo Organization.
    const runId = story.id('worktime:closed-history');
    const plans = await closedPeriodResultsSheet.plan(as, rows, { runId, origin: { importRunId: runId }, mode: 'changes', cutoverDate, fromRun: () => null });
    for (const plan of plans) {
      if ('issues' in plan) throw new Error(`The demo closed-results sheet was refused: ${JSON.stringify(plan.issues)}`);
      if (plan.action === 'create') await plan.step.command(as, plan.step.input as never, plan.step.options);
    }
  });
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    await seedClosedHistory(ctx, story);
    const from = LocalDate.addDays(story.anchor, -DAYS);
    const to = LocalDate.addDays(story.anchor, -1);
    const candidates = story.relationships.filter(item => !item.draft && LocalDate.compare(item.start, to) <= 0 && (item.end === null || LocalDate.compare(item.end, from) >= 0));
    const marked = new Set((await punches(ctx, { relationshipIds: candidates.map(item => item.id), from, to })).map(mark => mark.relationshipId));
    const byEntity = new Map<Id, Id[]>();
    for (const relationship of candidates) {
      if (!marked.has(relationship.id)) continue;
      byEntity.set(relationship.legalEntityId, [...(byEntity.get(relationship.legalEntityId) ?? []), relationship.id]);
    }
    for (const [legalEntityId, relationshipIds] of byEntity) {
      const stored = await recompute(ctx, { relationshipIds, from, to });
      await recordAuditEvent(ctx, {
        action: 'worktime.results.recomputed',
        subject: { kind: subjectKinds.parse('legal_entity'), id: legalEntityId, legalEntityId },
        reason: `${relationshipIds.length} relationships, ${stored.days} days`,
      });
    }
    await overtime(ctx, story);
  },
};
