import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { responsibilityFor, type AgendaItem, type AgendaSourceDefinition } from '../../../kernel/agenda';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { people } from '../../../kernel/people-port';
import { defineWorkKind, schedule, type DueWork } from '../../../kernel/scheduler';
import { getLegalEntity } from '../../../kernel/structure';
import { openChecklist, type OwnerRule } from '../../../kernel/tasks';
import { today } from '../../../kernel/time';
import type { Id } from '../../../kernel/ids';
import { tenant } from '../exposure/store';
import { accidentRules, covered, deadlineOfAccident } from './reports';
import { type Occurrence, subject } from './records';
import { safetyAccidentReport as reports, safetyOccurrence as occurrences, safetyReportabilityDecision as decisions } from './schema';

const copy = 'huvela.safety.accident_reports';
const link = '/huvela/safety/accident-reports';
export const accidentDeadlineWork = defineWorkKind('safety.accidentReportDeadline', z.object({}));
const notice = { labelKey: `${copy}.title`, categoryKey: 'huvela.safety.nav.group', titleKey: `${copy}.title`, channels: ['in_app'], mandatory: true, sensitivity: 'normal', link: () => link } as const;
export const accidentDeadlineNotice = defineNotificationType({ ...notice, key: 'safety.accident_deadline', bodyKey: `${copy}.deadline`, descriptionKey: `${copy}.deadline`, params: {} });
export const fatalAccidentNotice = defineNotificationType({ ...notice, key: 'safety.fatal_accident', bodyKey: `${copy}.death_checklist`, descriptionKey: `${copy}.death_checklist`, urgent: true, params: {} });

async function coveredParties(ctx: OperationContext, row: Occurrence) {
  const result: Id[] = [];
  const { rules } = await accidentRules(ctx, row);
  if (rules) for (const party of row.parties) {
    if (party.injured && party.relationshipId && !result.includes(party.relationshipId) && await covered(ctx, row, party.relationshipId, rules)) result.push(party.relationshipId);
  }
  return result;
}

async function route(ctx: OperationContext, row: Occurrence) {
  const entity = await getLegalEntity(ctx, { id: row.legalEntityId });
  const on = today(ctx.clock, entity.timeZone);
  return { ...await responsibilityFor(ctx, { legalEntityId: row.legalEntityId, family: 'safety', on }), on };
}

export async function startAccidentDeadline(ctx: CommandContext, row: Occurrence) {
  if (!row.kind || !row.consequence || !row.parties.some(p => p.injured && p.relationshipId)) return null;
  const { rules } = await accidentRules(ctx, row);
  if (!rules || !(await coveredParties(ctx, row)).length) return null;
  const fatal = row.consequence === 'fatal';
  const due = await deadlineOfAccident(ctx, row, row.occurredAt ?? row.reportedAt, fatal);
  await schedule(ctx, accidentDeadlineWork, { subject: subject(row), key: row.id, due: due.at, payload: {} });
  if (fatal) {
    const { holder, recipients, on } = await route(ctx, row);
    const owner: OwnerRule | null = holder?.kind === 'person' ? { kind: 'person', personId: holder.personId } : holder?.kind === 'profile' ? { kind: 'profile_holders', profile: holder.profile } : null;
    if (owner && recipients.length) {
      await openChecklist(ctx, {
        definition: { key: 'safety.fatal_accident', name: 'Fatal accident response', nameKey: `${copy}.title`, fallback: owner,
          items: rules.deathChecklist.map(key => ({ key, title: 'Fatal accident response', titleKey: `${copy}.${key}`, owner, due: { anchor: 'due_on', rule: { kind: 'relative', amount: 0, unit: 'calendar_days', direction: 'after' } }, evidence: { kind: 'none' } })),
        }, origin: { area: 'safety', ref: row.id }, anchors: { due_on: on }, subject: subject(row),
      });
      await emit(ctx, { type: fatalAccidentNotice, recipients, subject: subject(row), key: `safety:fatal:${row.id}`, params: {} });
    }
  }
  return due;
}

async function completionOf(ctx: OperationContext, row: Occurrence, relationshipId: Id) {
  const [latest] = await ctx.tx.select({ decision: decisions.decision }).from(decisions).where(and(tenant(ctx, decisions), eq(decisions.occurrenceId, row.id), eq(decisions.relationshipId, relationshipId))).orderBy(desc(decisions.revision)).limit(1);
  const [initial] = await ctx.tx.select({ id: reports.id, state: reports.state }).from(reports).where(and(tenant(ctx, reports), eq(reports.occurrenceId, row.id), eq(reports.relationshipId, relationshipId), eq(reports.kind, 'initial')));
  return { initial, completion: initial?.state === 'receipt_recorded' ? 'done' as const : latest?.decision === 'not_reportable' && !initial ? 'not_applicable' as const : 'open' as const };
}

export async function handleAccidentDeadline(ctx: CommandContext, work: DueWork) {
  const [row] = await ctx.tx.select().from(occurrences).where(and(tenant(ctx, occurrences), eq(occurrences.id, work.subject.id)));
  if (!row?.accidentDeadline || row.accidentDeadline.at > ctx.clock.now()) return;
  for (const id of await coveredParties(ctx, row)) {
    if ((await completionOf(ctx, row, id)).completion !== 'open') continue;
    const { recipients } = await route(ctx, row);
    if (recipients.length) await emit(ctx, { type: accidentDeadlineNotice, recipients, subject: subject(row), key: `safety:deadline:${row.id}`, params: {} });
    break;
  }
}

export const accidentAgenda: AgendaSourceDefinition = {
  code: 'safety.accident_reports', area: 'safety', families: ['safety'], authoritative: true,
  async items(ctx, { from, to, legalEntityIds }) {
    const rows = await ctx.tx.select().from(occurrences).where(and(tenant(ctx, occurrences), inArray(occurrences.legalEntityId, legalEntityIds)));
    const items: AgendaItem[] = [];
    for (const row of rows) {
      const due = row.accidentDeadline;
      if (!due || due.on < from || due.on > to) continue;
      for (const relationshipId of await coveredParties(ctx, row)) {
        const worker = await people(ctx).employment(ctx, { relationshipId });
        if (!worker) continue;
        const { initial, completion } = await completionOf(ctx, row, relationshipId);
        items.push({ key: `safety.accident_report:${row.id}:${relationshipId}`, family: 'safety', kind: 'deadline', titleKey: `${copy}.title`, legalEntityId: row.legalEntityId, establishmentId: row.establishmentId,
          subject: { kind: subject(row).kind, id: row.id, personId: worker.personId, relationshipId }, due: due.on, dataClass: 'health_occupational', statutory: true, completion,
          evidence: completion === 'done' && initial ? { kind: 'filing_receipt', ref: initial.id, label: `${copy}.title`, link } : null,
          explanation: { ruleKey: `${copy}.deadline`, citation: due.source, unconfirmed: `${copy}.provisional` }, link,
        });
      }
    }
    return { status: 'answered', items };
  },
};
