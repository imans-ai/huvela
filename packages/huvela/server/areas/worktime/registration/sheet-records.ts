import { and, asc, eq, inArray } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import { Instant, TimeZone } from '../../../kernel/time';
import { identifiersOf } from '../../people';
import type { RecorderView } from '../../timeclock';
import { worktimeShiftTemplateVersion } from '../arrangements/schema';
import { worktimeHourBankEntry } from '../bank/schema';
import type { SheetRow } from '../closing/shared';
import { worktimeDayResult } from '../results/schema';
import type { AejInput, FilesRules } from './ports';

type Output = { -readonly [K in 'recorders' | 'workers' | 'schedules' | 'marks' | 'movements']: AejInput[K][number][] };
type Exclusion = 'managerial_recorder' | 'no_formal_marks' | 'identity_missing' | 'recording_incomplete';
const sources = { original: 'O', included: 'I', declared: 'I', pre_assigned: 'P', exception: 'X' } as const;

function atLocal(at: Instant, zone: TimeZone): string {
  const local = Instant.inZone(at, zone);
  const minutes = Math.abs(Math.trunc(local.offsetSeconds / 60));
  return `${local.date}T${local.time}${local.offsetSeconds < 0 ? '-' : '+'}${String(Math.floor(minutes / 60)).padStart(2, '0')}${String(minutes % 60).padStart(2, '0')}`;
}

/** Uses exactly the Day Results pinned by the closed version, never today's pairing. */
export async function appendClosedSheet(ctx: OperationContext, sheet: SheetRow, recorders: readonly RecorderView[], out: Output, rules: FilesRules): Promise<Exclusion | null> {
  const frozen = sheet.frozen;
  if (!frozen || frozen.dayResultIds.length === 0) return 'no_formal_marks';
  const table = worktimeDayResult;
  const results = await ctx.tx.select().from(table).where(and(eq(table.organizationId, ctx.organization.id),
    eq(table.relationshipId, sheet.relationshipId), inArray(table.id, frozen.dayResultIds))).orderBy(asc(table.operationalDay));
  if (results.length !== frozen.dayResultIds.length) return 'recording_incomplete';
  const originals = results.flatMap(row => row.content.marks.filter(mark => mark.source === 'original'));
  const repOf = (id: string | null) => recorders.find(r => r.id === id);
  if (originals.some(mark => repOf(mark.recorderId)?.classification?.code === 'managerial')
    || frozen.statement?.days.some(day => day.marks.some(mark => mark.classification === 'managerial'))) return 'managerial_recorder';
  if (originals.length === 0 && !results.some(row => row.content.marks.some(mark => mark.source === 'exception'))) return 'no_formal_marks';
  if (originals.some(mark => !['rep_c', 'rep_a', 'rep_p'].includes(repOf(mark.recorderId)?.classification?.code ?? ''))) return 'recording_incomplete';
  if (results.some(row => row.content.orphans.length > 0)) return 'recording_incomplete';
  const identifiers = await identifiersOf(ctx, { personId: sheet.personId, on: sheet.startsOn });
  const cpf = identifiers.items.find(item => item.scheme === 'cpf' && item.validity === 'valid')?.value;
  if (!cpf || !frozen.statement?.worker.name) return 'identity_missing';
  const worker = String(out.workers.length + 1);
  const marks: Output['marks'] = [];
  const reps: Output['recorders'] = [];
  const schedules: Output['schedules'] = [];
  for (const { content, operationalDay, manifest } of results) {
    const zone = TimeZone.parse(content.zone);
    const statementDay = frozen.statement.days.find(day => day.date === operationalDay);
    const templateId = manifest.templateVersionId;
    let schedule: string | undefined;
    if (templateId && content.pairs.length > 0) {
      const t = worktimeShiftTemplateVersion;
      const [template] = await ctx.tx.select().from(t).where(and(eq(t.organizationId, ctx.organization.id), eq(t.id, templateId)));
      if (template) {
        const draftShift = contractShift(template.content.segments, rules);
        const existing = [...out.schedules, ...schedules].find(row => JSON.stringify(row.times) === JSON.stringify(draftShift.times) && row.minutes === draftShift.minutes);
        schedule = existing?.id ?? String(out.schedules.length + schedules.length + 1);
        if (!existing) schedules.push({ id: schedule, ...draftShift });
      }
    }
    let pair = 0;
    for (const bounds of content.pairs) {
      const start = content.marks.find(m => m.id === bounds.entry);
      const end = content.marks.find(m => m.id === bounds.exit);
      if (!start || !end) return 'recording_incomplete';
      const middle = content.derivedMarks.filter(m => m.source === 'pre_assigned' && start.at < m.at && m.at < end.at);
      for (const mark of [start, ...middle, end]) {
        const kind = mark === start || (mark !== end && mark.direction === 'in') ? 'E' : 'S';
        if (kind === 'E') pair += 1;
        const rep = repOf(mark.recorderId);
        let recorder: string | undefined;
        if (rep) {
          const code = rep.classification?.code;
          const registration = code === 'rep_a' ? rep.backing?.reference : rep.externalIdentity?.serial;
          if (!registration || !code) return 'recording_incomplete';
          const existing = [...out.recorders, ...reps].find(r => r.registration === registration && r.classification === code);
          recorder = existing?.id ?? String(out.recorders.length + reps.length + 1);
          if (!existing) reps.push({ id: recorder, registration, classification: code });
        }
        const source = sources[mark.source];
        const local = Instant.inZone(mark.at, zone);
        const reason = source === 'I' ? statementDay?.marks.find(m => m.source === 'included' && m.date === local.date && m.time === local.time)?.reason ?? 'included' : undefined;
        marks.push({ worker, at: atLocal(mark.at, zone), recorder, source, kind, pair, schedule: pair === 1 && kind === 'E' ? schedule : undefined, reason });
      }
    }
    for (const mark of statementDay?.marks ?? []) {
      if (mark.source === 'disregarded') {
        const rep = repOf(mark.recorderId ?? null);
        const code = rep?.classification?.code;
        const registration = code === 'rep_a' ? rep?.backing?.reference : rep?.externalIdentity?.serial;
        if (!mark.instant || !code || !registration) return 'recording_incomplete';
        const existing = [...out.recorders, ...reps].find(r => r.classification === code && r.registration === registration);
        const recorder = existing?.id ?? String(out.recorders.length + reps.length + 1);
        if (!existing) reps.push({ id: recorder, classification: code, registration });
        marks.push({ worker, at: atLocal(mark.instant, zone), recorder, source: 'O', kind: 'D', reason: mark.reason ?? 'disregarded' });
      }
    }
    for (const item of statementDay?.marks ?? []) {
      if (item.source !== 'declared' || !item.instant || !item.direction) continue;
      if (item.direction === 'in') pair += 1;
      marks.push({ worker, at: atLocal(item.instant, zone), kind: item.direction === 'in' ? 'E' : 'S', source: 'I', pair, reason: item.reason ?? 'declared' });
    }
  }
  if (marks.length === 0) return 'no_formal_marks';
  out.workers.push({ id: worker, cpf, name: frozen.statement.worker.name, registration: frozen.statement.worker.registrationNumber ?? undefined });
  out.recorders.push(...reps);
  out.schedules.push(...schedules);
  out.marks.push(...marks.sort((a, b) => a.at.localeCompare(b.at)));
  const restLost = (frozen.periodQuantities.weekly_rest_lost_days ?? 0) > 0;
  for (const { content, operationalDay } of results) {
    if (content.statutoryRest?.weeklyRest && !restLost) out.movements.push({ worker, day: operationalDay, kind: 'weekly_rest' });
    if (content.statutoryRest?.unjustified) out.movements.push({ worker, day: operationalDay, kind: 'unjustified' });
    if (content.statutoryRest?.holidayRest) out.movements.push({ worker, day: operationalDay, kind: 'holiday_rest' });
  }
  const b = worktimeHourBankEntry;
  const entries = await ctx.tx.select().from(b).where(and(eq(b.organizationId, ctx.organization.id), eq(b.sheetId, sheet.id), inArray(b.kind, ['credit', 'debit'])))
    .orderBy(asc(b.postedOn), asc(b.id));
  for (const entry of entries) {
    if (entry.kind === 'credit' || entry.kind === 'debit') out.movements.push({ worker, day: entry.postedOn, kind: entry.kind, seconds: entry.seconds });
  }
  return null;
}

type Segment = (typeof worktimeShiftTemplateVersion.$inferSelect)['content']['segments'][number];

function contractShift(segments: readonly Segment[], rules: FilesRules) {
  const wall = (value: { time: string; day: number }) => {
    const [h = 0, m = 0, s = 0] = value.time.split(':').map(Number);
    return value.day * 86400 + h * 3600 + m * 60 + s;
  };
  const work = segments.filter(segment => segment.kind === 'work');
  const minutes = rules.contractualMinutes({
    work: work.map(segment => ({ from: wall(segment.from), to: wall(segment.to) })),
    unpaidBreakSeconds: segments.reduce((sum, segment) => sum + (segment.kind === 'break' && !segment.paid ? segment.durationSeconds : 0), 0),
  });
  return { minutes, times: work.flatMap(segment => [segment.from.time, segment.to.time].map(time => time.slice(0, 5).replace(':', ''))) };
}
