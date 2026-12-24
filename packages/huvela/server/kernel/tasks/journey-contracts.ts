import type { DataClass } from '../access';
import type { CommandContext, OperationContext } from '../http';
import type { Id } from '../ids';
import type { LocalDate } from '../time';

/** What a Journey Action's `start` is told. */
export interface JourneyActionStart {
  readonly journeyId: Id;
  readonly itemKey: string;
  readonly relationshipId: Id;
  readonly params: Readonly<Record<string, unknown>>;
  /** The Reference Date the item is due against (the start date, the last day), when it has one. */
  readonly referenceDate?: LocalDate | null;
}

export type JourneyActionStatus = 'open' | 'done' | 'blocked' | 'cancelled';
export type JourneyActionReversal = 'reversed' | 'needs_human' | 'nothing_to_reverse';

/** An action whose status provides record evidence for a Journey Task. */
export interface JourneyActionDefinition {
  /** `<module folder>.<snake_case>`, the owner's folder first. */
  readonly key: string;
  readonly owner: string;
  /** Whether the work is a legal duty: its Item must then be a Statutory Item. */
  readonly statutory: boolean;
  readonly params: Readonly<Record<string, 'text' | 'date' | 'boolean' | 'number'>>;
  start(ctx: CommandContext, input: JourneyActionStart): Promise<string>;
  status(ctx: OperationContext, ref: string): Promise<JourneyActionStatus>;
  reverse(ctx: CommandContext, ref: string, reason: string): Promise<JourneyActionReversal>;
}

/** What a holding is proposed to become when its relationship ends or moves. */
export type HoldingAction = 'reassign' | 'appoint_acting' | 'end' | 'revoke' | 'return' | 'carry_over';

export interface Holding {
  readonly kind: string;
  /** A safe label (the item and its tag), never a credential or a note. */
  readonly label: string;
  readonly ref: Id;
  /** The command that acts on it, `<module>.<operation>`. */
  readonly command: string;
  readonly proposedAction: HoldingAction;
  readonly due: string | null;
}

/** The owner lists what a relationship holds on a date. */
export interface HoldingsSourceDefinition {
  readonly kind: string;
  readonly owner: string;
  readonly dataClass: DataClass;
  find(ctx: OperationContext, input: { relationshipId: Id; date: string }): Promise<readonly Holding[]>;
}
