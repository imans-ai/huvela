import { and, asc, inArray } from 'drizzle-orm';
import { getDocument, readLink } from '../../../kernel/documents';
import { defineCommand, defineQuery, matchesWords, pageOf, searchWords } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { listLegalEntities } from '../../../kernel/structure';
import { displayNames, relationshipsIn } from '../../people';
import { needsFor } from './needs';
import { ensureExam } from './commands';
import type { ExamPurpose } from './ports';
import { appointment, exam } from './schema';
import { type Exam, findExam, history, MANAGE, mayRead, readingDay, refuse, requirePermission, subjectOf, tenant, VIEW, writeAccess } from './store';

export const examReferral = defineQuery('occupational-health.examReferral', async (ctx, input: { examId: Id }) => {
  requirePermission(ctx, VIEW);
  const row = await findExam(ctx, input.examId);
  if (!row?.referralId || !await mayRead(ctx, row, VIEW)) refuse('exam_referral', 'not_found');
  const doc = await getDocument(ctx, { id: row.referralId });
  if (!doc.current) refuse('exam_referral', 'not_found');
  return readLink(ctx, { versionId: doc.current.id });
});

export const openExamNeed = defineCommand('occupational-health.openExamNeed', async (ctx, input: { relationshipId: Id; purpose: ExamPurpose; anchor: string }) => {
  requirePermission(ctx, MANAGE);
  const day = readingDay(ctx);
  const subject = await subjectOf(ctx, input.relationshipId, day);
  if (!subject) refuse('employment_relationship', 'not_found');
  await writeAccess(ctx, MANAGE, subject);
  const exams = await history(ctx, input.relationshipId);
  const need = (await needsFor(ctx, subject, day, exams)).find(row => row.purpose === input.purpose && row.anchor === input.anchor);
  if (!need?.dueOn || !['required', 'overdue'].includes(need.state)) refuse('exam_need_not_open');
  const { id } = await ensureExam(ctx, subject, { purpose: need.purpose, anchor: need.anchor, dueOn: need.dueOn });
  return { id };
});

export const examWorklist = defineQuery('occupational-health.examWorklist', async (ctx, input: {
  q?: string; page?: number; pageSize?: number; view?: 'needs' | 'exams' | 'appointments' | 'referrals' | 'imports';
}) => {
  requirePermission(ctx, VIEW);
  const date = readingDay(ctx);
  const view = input.view ?? 'needs';
  const rows = await ctx.tx.select().from(exam).where(tenant(ctx, exam)).orderBy(asc(exam.dueOn), asc(exam.id));
  const histories = Map.groupBy(rows, row => row.relationshipId);
  const visible = new Map<string, boolean>();
  async function canRead(subject: Pick<Exam, 'relationshipId' | 'personId' | 'legalEntityId'>) {
    if (!visible.has(subject.relationshipId)) visible.set(subject.relationshipId, await mayRead(ctx, subject, VIEW));
    return visible.get(subject.relationshipId) === true;
  }
  const items: { id: string; personId: Exam['personId']; purpose: Exam['purpose']; state: string; date: string | null; detail?: string; procedures?: readonly string[]; version?: number; referred?: boolean; occasion?: { relationshipId: Id; anchor: string } }[] = [];
  if (view === 'needs') {
    const entities = await listLegalEntities(ctx, {});
    const active = await relationshipsIn(ctx, { legalEntityIds: entities.map(row => row.id), on: date, reader: { capability: VIEW } });
    const subjects = new Map(active.map(({ id, ...row }) => [id, { ...row, relationshipId: id }]));
    for (const [id] of histories) {
      if (subjects.has(id)) continue;
      const subject = await subjectOf(ctx, id, date);
      if (subject) subjects.set(id, { ...subject, registrationNumber: null });
    }
    for (const subject of subjects.values()) {
      if (!await canRead(subject)) continue;
      for (const need of await needsFor(ctx, subject, date, histories.get(subject.relationshipId) ?? [])) {
        items.push({ id: `${subject.relationshipId}:${need.purpose}:${need.anchor}`, personId: subject.personId,
          purpose: need.purpose, state: need.state, date: need.dueOn, procedures: need.procedures,
          ...(!histories.get(subject.relationshipId)?.some(row => row.purpose === need.purpose && row.anchor === need.anchor && row.state !== 'cancelled') && need.dueOn && ['required', 'overdue'].includes(need.state)
            ? { occasion: { relationshipId: subject.relationshipId, anchor: need.anchor } }
            : {}) });
      }
    }
  }
  else {
    const exams: Exam[] = [];
    for (const row of rows) {
      if ((view === 'referrals' && !row.referralId) || (view === 'imports' && !row.providerReference)) continue;
      if (await canRead(row)) exams.push(row);
    }
    if (view === 'appointments' && exams.length) {
      const byId = new Map(exams.map(row => [row.id, row]));
      const appointments = await ctx.tx.select().from(appointment).where(and(tenant(ctx, appointment), inArray(appointment.examId, [...byId.keys()])));
      for (const slot of appointments) {
        const row = byId.get(slot.examId)!;
        items.push({ id: slot.id, personId: row.personId, purpose: row.purpose, state: slot.state, date: slot.at, detail: slot.place });
      }
    }
    else if (view !== 'appointments') {
      for (const row of exams) items.push({ id: row.id, personId: row.personId, purpose: row.purpose, state: row.state,
        date: row.performedOn ?? row.dueOn, referred: !!row.referralId, ...(view === 'exams' ? { version: row.version } : {}), ...(view === 'imports' && row.providerReference ? { detail: row.providerReference } : {}) });
    }
  }
  const names = await displayNames(ctx, { personIds: [...new Set(items.map(item => item.personId))], purpose: 'everyday' });
  const words = searchWords(input.q);
  return pageOf(items.map(({ personId, ...item }) => ({ ...item, name: names.get(personId) ?? null }))
    .filter(item => matchesWords(words, item.name))
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.id.localeCompare(b.id)), input);
});
