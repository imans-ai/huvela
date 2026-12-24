/**
 * Composition registration of operation group `engine` of the `journeys` area: its subject kinds
 * and capability rules; the reactions to the `tasks` events (a Journey's items follow their Tasks,
 * and a Journey completes, or finishes cancelling, with its Checklist); the Person Record tab
 * "Journeys" (through the people area's frame registry); and the Home cards "My plan", "Starting
 * this week" and "Leaving this week". Run at boot by `server/composition/journeys.ts`, in the group
 * order.
 *
 * Other areas' Journey Actions, Collection Sections, kit items, protection sources and Holdings
 * sources are registered from their own composition files with the
 * registries of `server/areas/journeys/ports.ts`.
 */
import { dueWithin, isJourneyList, myJourneys, onChecklistCompleted, onTaskClosed, registerEngine } from '../../areas/journeys';
import { registerRecordTabRule } from '../../areas/people/ports';
import { registerPortImplementation } from '../../kernel/country';
import { defineHomeCard, registerHomeCard } from '../../kernel/nav';
import { subscribe } from '../../kernel/outbox';
import { taskCancelled, taskCompleted, taskListCompleted, taskWaived } from '../../kernel/tasks';
import { registerRecordEvidence } from '../../kernel/tasks/ports';
import { TimeZone, today } from '../../kernel/time';
import { brJourneyBlocks } from '../../packs/br/journeys/blocks';
import { genericJourneyBlocks } from '../../packs/generic/journeys/blocks';

/** The Person Record tab's id, the same as the client contribution's. */
const JOURNEYS_TAB = 'engine.journeys';
const WEEK = 7;

export function register(): void {
  registerPortImplementation(brJourneyBlocks, genericJourneyBlocks);
  registerRecordEvidence('journeys.unavailable_action', async () => ({ ready: false, rule: 'evidence_unsupported' }));
  registerEngine();
  subscribe(taskCompleted, {
    name: 'journeys.itemDone',
    handle: async (ctx, event) => {
      if (isJourneyList(event.data)) await onTaskClosed(ctx, { journeyId: event.data.subjectId, taskId: event.data.taskId, state: 'done' });
    },
  });
  subscribe(taskWaived, {
    name: 'journeys.itemWaived',
    handle: async (ctx, event) => {
      if (isJourneyList(event.data)) await onTaskClosed(ctx, { journeyId: event.data.subjectId, taskId: event.data.taskId, state: 'waived' });
    },
  });
  subscribe(taskCancelled, {
    name: 'journeys.itemCancelled',
    handle: async (ctx, event) => {
      if (isJourneyList(event.data)) await onTaskClosed(ctx, { journeyId: event.data.subjectId, taskId: event.data.taskId, state: 'cancelled' });
    },
  });
  subscribe(taskListCompleted, {
    name: 'journeys.checklistCompleted',
    handle: async (ctx, event) => {
      if (isJourneyList(event.data)) await onChecklistCompleted(ctx, { journeyId: event.data.subjectId });
    },
  });
  registerRecordTabRule({
    id: JOURNEYS_TAB,
    visible: (_ctx, viewer) => !viewer.self && viewer.can('huvela.journeys.view'),
  });
  registerHomeCard(defineHomeCard({
    id: 'journeys.my-plan',
    order: 45,
    permission: 'huvela.self.use',
    visible: async ctx => (await myJourneys(ctx, {})).journeys.some(item => item.state === 'open'),
    data: async (ctx) => {
      const mine = (await myJourneys(ctx, {})).journeys.filter(item => item.state === 'open');
      return {
        journeys: mine.length,
        tasks: mine.reduce((sum, item) => sum + item.items.filter(view => view.mine && view.taskState === 'open').length, 0),
      };
    },
  }));
  registerHomeCard(defineHomeCard({
    id: 'journeys.starting-this-week',
    order: 46,
    permission: 'huvela.journeys.view',
    data: async ctx => ({ count: await dueWithin(ctx, { kind: 'onboarding', from: today(ctx.clock, TimeZone.utc), days: WEEK }) }),
  }));
  registerHomeCard(defineHomeCard({
    id: 'journeys.leaving-this-week',
    order: 47,
    permission: 'huvela.journeys.view',
    data: async ctx => ({ count: await dueWithin(ctx, { kind: 'offboarding', from: today(ctx.clock, TimeZone.utc), days: WEEK }) }),
  }));
}
