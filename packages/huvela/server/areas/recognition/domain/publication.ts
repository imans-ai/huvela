/**
 * The publication rule of a Recognition (ADR 0132). Pure.
 *
 * Each recipient's preference decides their part when the Recognition is given; a Recognition is
 * public only when every recipient allows it, the author asked for the wall, the wall is on and no
 * one named on it is under a Visibility Restriction. A recipient who hides it or an author who
 * withdraws it removes it everywhere. A recipient without a Host User waits
 * (`awaiting_recipient`); their preference applies from the day they can sign in.
 */
import type { PartState, Preference, RecognitionState, RequestedAudience } from './model';

/** The preference that applies to a person: a Visibility Restriction forces `only_to_me`; else their own choice, else the Organization's default. */
export function effectivePreference(input: { readonly chosen: Preference | null; readonly organizationDefault: Preference; readonly restricted?: boolean }): Preference {
  if (input.restricted) return 'only_to_me';
  return input.chosen ?? input.organizationDefault;
}

/** A recipient's part when the Recognition is given. */
export function initialPart(input: { readonly audience: RequestedAudience; readonly preference: Preference; readonly linked: boolean }): PartState {
  if (!input.linked) return 'awaiting_recipient';
  if (input.audience === 'private') return 'private';
  if (input.preference === 'publicly') return 'allowed';
  if (input.preference === 'ask_me_first') return 'pending';
  return 'private';
}

/**
 * A part as it stands today: a recipient who was waiting for a Host User and now has one gets the
 * part their preference gives; every other part is what was stored.
 */
export function effectivePart(input: { readonly state: PartState; readonly audience: RequestedAudience; readonly preference: Preference; readonly linked: boolean }): PartState {
  if (input.state !== 'awaiting_recipient' || !input.linked) return input.state;
  return initialPart({ audience: input.audience, preference: input.preference, linked: true });
}

/**
 * Where a Recognition stands for everyone but its author and recipients:
 * - `removed`: withdrawn, hidden by a recipient or by a moderator; nobody sees it;
 * - `public`: on the wall;
 * - `waiting`: every part allows it or waits for an answer or a Host User;
 * - `private`: between the author and the recipients.
 */
export type Publication = 'removed' | 'public' | 'waiting' | 'private';

export interface PublicationInput {
  readonly state: RecognitionState;
  readonly audience: RequestedAudience;
  /** The parts as they stand today (`effectivePart`). */
  readonly parts: readonly PartState[];
  readonly wallOn: boolean;
  /** Someone named on it (the author or a recipient) is under a Visibility Restriction. */
  readonly restricted: boolean;
}

export function publicationOf(input: PublicationInput): Publication {
  if (input.state !== 'active' || input.parts.length === 0 || input.parts.includes('hidden')) return 'removed';
  if (input.audience === 'private' || !input.wallOn || input.restricted || input.parts.includes('private')) return 'private';
  if (input.parts.every(part => part === 'allowed')) return 'public';
  return 'waiting';
}

/** Who a viewer is to a Recognition. */
export type Role = 'author' | 'recipient' | 'colleague';

/** Whether a viewer sees a Recognition: its author and recipients while it is not removed, anyone else when it is public. */
export function visibleTo(publication: Publication, role: Role): boolean {
  if (publication === 'removed') return false;
  return role !== 'colleague' || publication === 'public';
}
