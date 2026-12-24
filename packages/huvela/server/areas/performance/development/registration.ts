/**
 * What the `development` group registers at boot, called from its composition file: the subject
 * kinds of its records, the notification types, the Inbox source of plans to accept, the Person
 * Record tab rule, and the reactions that keep a plan with its Person (a relationship confirmed, or
 * a termination applied, checks the Person's live plans on its date). Plans are read and written
 * under `huvela.performance.participate`, which the spine registers on the self and reporting-line
 * rules; the mentor's Involvement Rule is registered by the composition file.
 */
import { and, eq } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { type Id, type SubjectRef, subjectKinds } from '../../../kernel/ids';
import { type InboxSource, registerInboxSource } from '../../../kernel/inbox';
import { registerNotificationType } from '../../../kernel/notifications';
import { type EventData, subscribe } from '../../../kernel/outbox';
import { registerWorkHandler, schedule } from '../../../kernel/scheduler';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { movementApplied, relationshipConfirmed } from '../../people';
import { PERFORMANCE_PARTICIPATE, PERFORMANCE_VIEW } from '../templates/common';
import { managerPersonOf, reachPlans, relationshipsInForce } from './access';
import { MY_PLAN_PAGE, actionKind, developmentToday, planKind } from './common';
import { reconcilePlacement } from './plans';
import { type DevelopmentActionKind, registerActionKind } from './ports';
import { reconcileContributedActions } from './reconcile';
import { NOTIFICATION_TYPES, placementCheck } from './signals';
import { performanceDevelopmentPlan } from './schema';

/** The subscriber name of a kind's completion event: `performance.development` and the key in camel case. */
function subscriberName(key: string): string {
  return `performance.development${key.split(/[^a-z0-9]+/).map(part => part.charAt(0).toUpperCase() + part.slice(1)).join('')}`;
}

/** Register a contributed action kind and its optional completion subscriber from composition. */
export function registerDevelopmentActionKind<D extends EventData>(kind: DevelopmentActionKind<D>): () => void {
  const removeKind = registerActionKind(kind);
  const completion = kind.completion;
  const unsubscribe = completion
    ? subscribe(completion.event, {
        name: subscriberName(kind.key),
        handle: async (ctx, event) => {
          const ref = completion.refOf(event.data);
          if (ref) await reconcileContributedActions(ctx, { kind: kind.key, ref });
        },
      })
    : null;
  return () => {
    removeKind();
    unsubscribe?.();
  };
}

/** The id of the Person Record tab "Development", shared with the client contribution. */
export const DEVELOPMENT_TAB = 'performance.development';

/** Whether the viewer is the Person's manager today on one of their relationships. */
async function managesToday(ctx: OperationContext, personId: Id): Promise<boolean> {
  const viewer = await linkedPersonOf(ctx);
  if (viewer === null) return false;
  for (const relationship of await relationshipsInForce(ctx, personId)) {
    if (await managerPersonOf(ctx, relationship.relationshipId) === viewer) return true;
  }
  return false;
}

/**
 * The rule that lists the tab on a Person Record (its shape is the `people` area's
 * `RecordTabRule`): the Person, their manager today, or HR reading `performance` about them.
 */
export const developmentTab = {
  id: DEVELOPMENT_TAB,
  visible: async (ctx: OperationContext, viewer: { readonly personId: Id; readonly classes: readonly string[]; readonly self: boolean; can(permission: string): boolean }): Promise<boolean> => {
    if (viewer.can(PERFORMANCE_PARTICIPATE) && (viewer.self || await managesToday(ctx, viewer.personId))) return true;
    return viewer.can(PERFORMANCE_VIEW) && viewer.classes.includes('performance');
  },
};

/** The plans the viewer's manager drafted for them that wait for their acceptance. */
async function draftsToAccept(ctx: OperationContext) {
  const viewer = await linkedPersonOf(ctx);
  if (viewer === null) return [];
  const p = performanceDevelopmentPlan;
  const drafts = await reachPlans(ctx, and(eq(p.personId, viewer), eq(p.state, 'draft'), eq(p.draftedBy, 'manager'))!);
  return drafts.filter(item => item.role === 'person').map(item => item.row);
}

/** One item per plan the viewer's manager drafted for them and that waits for their acceptance. */
export const acceptanceSource: InboxSource = {
  key: 'performance.development_acceptance',
  kind: 'work',
  permission: PERFORMANCE_PARTICIPATE,
  async pending(ctx) {
    return (await draftsToAccept(ctx)).map(row => ({
      id: row.id,
      titleKey: 'huvela.performance.development.inbox.to_accept',
      params: { title: row.title },
      since: row.createdAt,
      link: MY_PLAN_PAGE,
      version: row.version,
    }));
  },
  async count(ctx) {
    return { total: (await draftsToAccept(ctx)).length, overdue: 0 };
  },
};

/** Checks a Person's live plans on a date: now when it has come, else by due work on that day. */
async function checkOn(ctx: CommandContext, input: { personId: Id; on: LocalDate; subject: SubjectRef; key: string }): Promise<void> {
  if (LocalDate.compare(input.on, developmentToday(ctx)) <= 0) {
    await reconcilePlacement(ctx, { personId: input.personId });
    return;
  }
  await schedule(ctx, placementCheck, {
    subject: input.subject,
    key: input.key,
    due: { date: input.on, timeZone: TimeZone.utc },
    payload: { personId: input.personId },
  });
}

export function registerDevelopment(): void {
  for (const kind of [planKind, actionKind]) subjectKinds.register(kind, 'performance');
  for (const type of NOTIFICATION_TYPES) registerNotificationType(type);
  registerInboxSource(acceptanceSource);
  registerWorkHandler(placementCheck, async (ctx, work) => {
    await reconcilePlacement(ctx, { personId: work.payload.personId });
  });
  subscribe(relationshipConfirmed, {
    name: 'performance.developmentPlacementOnStart',
    handle: (ctx, event) => checkOn(ctx, {
      personId: event.data.personId,
      on: event.data.startDate,
      subject: event.subject,
      key: `development-placement:start:${event.data.relationshipId}`,
    }),
  });
  subscribe(movementApplied, {
    name: 'performance.developmentPlacementOnEnd',
    handle: async (ctx, event) => {
      if (event.data.type !== 'termination') return;
      await checkOn(ctx, {
        personId: event.data.personId,
        on: LocalDate.addDays(event.data.effectiveDate, 1),
        subject: event.subject,
        key: `development-placement:end:${event.data.movementId}`,
      });
    },
  });
}
