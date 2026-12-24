import { and, eq, gt, lte } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { ensureExam } from '../exams/commands';
import { examException } from '../exams/schema';
import { change, findExam, history, readingDay, refuse, serving, type Subject, subjectOf, tenant } from '../exams/store';
import { effectiveDeterminations } from './operations';

export const admissionExamPort = {
  async examFor(ctx: OperationContext, subject: Subject & { kind: string; start: LocalDate }): Promise<'fit' | 'not_fit' | 'pending' | 'not_required' | 'unknown'> {
    const { rules } = await serving(ctx, subject.legalEntityId, subject.start);
    if (!rules.admissionRequired(subject.kind)) return 'not_required';
    const rows = (await history(ctx, subject.relationshipId)).filter(row => row.purpose === 'admission' && row.state !== 'cancelled');
    const [evidence] = await effectiveDeterminations(ctx, rows.map(row => row.id));
    if (evidence) return evidence.conclusion === 'fit' ? 'fit' : 'not_fit';
    const date = readingDay(ctx);
    for (const row of rows) {
      const [exception] = await ctx.tx.select({ id: examException.id }).from(examException).where(and(tenant(ctx, examException), eq(examException.examId, row.id), lte(examException.createdAt, ctx.clock.now()), gt(examException.followUpOn, date))).limit(1);
      if (exception) return 'not_required';
    }
    return 'pending';
  },
};

type Start = { relationshipId: Id; referenceDate?: LocalDate | null };
function action(purpose: 'admission' | 'termination') {
  return {
    key: `occupational-health.${purpose}_exam`, owner: 'occupational-health', statutory: true, params: {},
    async start(ctx: CommandContext, input: Start) {
      const subject = await subjectOf(ctx, input.relationshipId, input.referenceDate ?? readingDay(ctx));
      if (!subject) refuse('employment_relationship', 'not_found');
      const date = purpose === 'admission' ? subject.start : input.referenceDate ?? subject.end;
      if (!date) refuse('exam_anchor_required', 'invalid_input');
      const { rules } = await serving(ctx, subject.legalEntityId, date);
      const dueOn = purpose === 'admission' ? date : LocalDate.addDays(date, rules.terminationDays);
      return (await ensureExam(ctx, subject, { purpose, anchor: purpose === 'admission' ? 'opening' : date, dueOn })).id;
    },
    async status(ctx: OperationContext, ref: string): Promise<'open' | 'done' | 'blocked' | 'cancelled'> {
      const row = await findExam(ctx, Id.parse(ref));
      if (!row || row.purpose !== purpose || row.state === 'cancelled') return 'cancelled';
      if (row.state === 'exempt') return 'done';
      if (row.state !== 'concluded') return 'open';
      if (purpose === 'termination') return 'done';
      const [evidence] = await effectiveDeterminations(ctx, [row.id]);
      return evidence?.conclusion === 'fit' ? 'done' : 'blocked';
    },
    async reverse(ctx: CommandContext, ref: string): Promise<'reversed' | 'needs_human' | 'nothing_to_reverse'> {
      const row = await findExam(ctx, Id.parse(ref), true);
      if (!row || row.purpose !== purpose || row.state === 'cancelled') return 'nothing_to_reverse';
      if (row.state !== 'required' || row.referralId) return 'needs_human';
      await change(ctx, row, { state: 'cancelled' }, 'exam.cancelled');
      return 'reversed';
    },
  };
}

export const examJourneyActions = [action('admission'), action('termination')];
