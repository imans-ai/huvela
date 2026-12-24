/**
 * Ports declared by operation group `meetings` of the `performance` area (the 1:1
 * context panels). Re-exported by the area's `ports.ts`.
 *
 * - **Agenda references.** An agenda item may name a goal, a Feedback, a review or a Development
 *   Action. The owner of each kind registers a resolver with `registerAgendaReference(kind,
 *   resolve)`, from a composition file: given the referenced ids, it returns the label and link of
 *   those the viewer may read, and leaves the others out. A kind with no resolver, or an id left
 *   out, is shown as hidden: the reference never reveals more than its owner would.
 * - **The goals brief** (`goals.briefFor`). `registerMeetingGoalsBrief`
 *   gives the Meeting's context panel the counterpart's goals; absent, the panel is not shown.
 * - **`learning.mentoringSeries`.** `learning` declares that port; this group serves it with
 *   `openMentorSeries` and `endMentorSeries` (the entry point), whose shape is `MentorSeriesProvider`.
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { AgendaReferenceKind } from './domain/series';

export interface ResolvedReference {
  readonly label: string;
  /** Where the viewer opens the target, if they have a page for it. */
  readonly href: string | null;
}

/** The references among `ids` the viewer may read; the others are left out. */
export type AgendaReferenceResolver = (ctx: OperationContext, ids: readonly Id[]) => Promise<ReadonlyMap<Id, ResolvedReference>>;

const resolvers = new Map<AgendaReferenceKind, AgendaReferenceResolver>();

/** Registers the resolver of one reference kind (its owner's composition file). Registering again replaces it. */
export function registerAgendaReference(kind: AgendaReferenceKind, resolve: AgendaReferenceResolver): () => void {
  resolvers.set(kind, resolve);
  return () => {
    if (resolvers.get(kind) === resolve) resolvers.delete(kind);
  };
}

/** The resolver of a kind, if its owner registered one. */
export function agendaReferenceResolver(kind: AgendaReferenceKind): AgendaReferenceResolver | null {
  return resolvers.get(kind) ?? null;
}

export interface GoalsBriefItem {
  readonly ref: string;
  readonly title: string;
  /** The goal's state as its owner names it (`on_track`, `at_risk`). */
  readonly status: string;
  /** `null` while unmeasured. */
  readonly attainment: number | null;
}

export interface GoalsBrief {
  readonly items: readonly GoalsBriefItem[];
}

/** The goals brief of the Meeting's context panel, read under the viewer's own access. */
export interface MeetingGoalsBrief {
  briefFor(ctx: OperationContext, input: { readonly personId: Id; readonly on: LocalDate }): Promise<GoalsBrief | null>;
}

let goalsBrief: MeetingGoalsBrief | null = null;

/** Wires the goals brief. Returns the removal, for tests. */
export function registerMeetingGoalsBrief(provider: MeetingGoalsBrief): () => void {
  goalsBrief = provider;
  return () => {
    if (goalsBrief === provider) goalsBrief = null;
  };
}

/** The wired goals brief, or `null`: the panel is then not shown. */
export function meetingGoalsBrief(): MeetingGoalsBrief | null {
  return goalsBrief;
}

/** What `learning.mentoringSeries` calls: the shape of `openMentorSeries` and `endMentorSeries`. */
export interface MentorSeriesProvider {
  openMentorSeries(ctx: CommandContext, input: { readonly mentorPersonId: Id; readonly menteePersonId: Id; readonly programmeRef: string }): Promise<{ readonly seriesId: Id }>;
  endMentorSeries(ctx: CommandContext, input: { readonly seriesId: Id; readonly reason: string }): Promise<{ readonly seriesId: Id; readonly ended: boolean }>;
}
