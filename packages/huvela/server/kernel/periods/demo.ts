/**
 * The `periods` kernel module's facts in the shared demo story: a demo fact group (a weekly working
 * time) for the employee persona, last month closed with a Period Lock that pinned it, and a Change
 * recorded late into that month, which left one unresolved Period Impact. The lock also watches a
 * demo Watched Stream for the same relationship, so its watches can be seen. All of it goes through
 * the entry points, as an area would. Read by `server/demo/seeds.ts`; never in production.
 */
import type { DemoSeed } from '../../demo';
import { defineSubjectKind, subjectKinds } from '../ids';
import { LocalDate } from '../time';
import { defineTimeline } from '../timeline';
import { definePeriodOwner, defineStream } from './periods';
import { periodDemoFact } from './schema';

const demoSubject = subjectKinds.register(defineSubjectKind('period_demo_subject'), 'periods');

/** The demo fact group: rows of `period_demo_fact`, one subject per Employment Relationship of the cast. */
export const demoWeeklyHours = defineTimeline({ name: 'periods.demo_weekly_hours', table: periodDemoFact, subject: demoSubject });

/** A Watched Stream of the demo: time marks, which no module reports yet. */
export const demoTimeMarks = defineStream('periods.demo_time_marks');

/**
 * The demo's closing owner. Its reopen Permission is declared nowhere and granted to nobody: the
 * demo lock is there to be looked at, and a real owner reopens with its own Permission.
 */
export const demoClosings = definePeriodOwner({ owner: 'periods', reopenPermission: 'huvela.periods.demo_reopen' });

export const demo: DemoSeed = {
  dependsOn: [],
  async seed(ctx, story) {
    const subjectId = story.persona('employee').relationshipId;
    const thisMonth = LocalDate.startOfMonth(story.anchor);
    const lastMonth = LocalDate.addMonths(thisMonth, -1);
    await demoWeeklyHours.change(ctx, {
      subjectId, from: LocalDate.addMonths(thisMonth, -6), value: { label: '44 h por semana' }, reason: 'Jornada do contrato de trabalho',
    });
    const used = await demoWeeklyHours.at(ctx, { subjectId, date: lastMonth });
    await demoClosings.lock(ctx, {
      kind: 'competence', from: lastMonth, to: thisMonth, artifact: { kind: 'period_demo_closing', id: story.id('periods:closing') }, uses: [used],
      watches: [{ stream: demoTimeMarks.name, subjectId }],
    });
    await demoWeeklyHours.change(ctx, {
      subjectId, from: LocalDate.addDays(lastMonth, 14), value: { label: '40 h por semana' }, reason: 'Jornada reduzida combinada com o colaborador, registrada com atraso',
    });
  },
};
