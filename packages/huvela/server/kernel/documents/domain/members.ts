/**
 * The member list of a Policy Document: who is asked to accept each version it
 * publishes. The list is filled by hand, or from an Audience version, whose members are stored at
 * each publication (a consumer stores who was obliged; nothing re-evaluates the Audience to decide
 * who owed something). What the Follow-up List of the intranet may read of a Person: one state of
 * the version in force, nothing else.
 */

/** Where a policy's member list comes from. */
export const POLICY_MEMBER_SOURCES = ['list', 'audience'] as const;
export type PolicyMemberSource = typeof POLICY_MEMBER_SOURCES[number];

/** A Person's Acceptance of the version in force, as the Follow-up List shows it. */
export const ACCEPTANCE_STATES = ['accepted', 'pending', 'not_required'] as const;
export type AcceptanceState = typeof ACCEPTANCE_STATES[number];

/**
 * `not_required` for a Person not on the member list; otherwise `accepted` when they accepted the
 * version in force and `pending` when they did not (an Acceptance of an earlier version never counts).
 */
export function acceptanceState(input: { member: boolean; acceptedCurrent: boolean }): AcceptanceState {
  if (!input.member) return 'not_required';
  return input.acceptedCurrent ? 'accepted' : 'pending';
}

/**
 * Where a member of the list stands on one version of a policy, as the HR follow-up counts them:
 * `accepted` that version; `not_applicable` when they were never asked for it (they joined later,
 * or the request was withdrawn); otherwise not accepted, split by how they could accept: `pending`
 * when they can sign in, `kiosk_only` when they can reach only a kiosk, and `no_sign_in` when they
 * can do neither (an Acceptance must be recorded on their behalf). Seeing a text is never accepting
 * it, and nothing turns silence into an Acceptance.
 */
export const FOLLOW_UP_STATES = ['accepted', 'pending', 'not_applicable', 'no_sign_in', 'kiosk_only'] as const;
export type FollowUpState = typeof FOLLOW_UP_STATES[number];

export function followUpState(input: { accepted: boolean; asked: boolean; signsIn: boolean; kioskOnly: boolean }): FollowUpState {
  if (input.accepted) return 'accepted';
  if (!input.asked) return 'not_applicable';
  if (input.signsIn) return 'pending';
  return input.kioskOnly ? 'kiosk_only' : 'no_sign_in';
}

/** A count of zero for every follow-up state. */
export function noFollowUp(): Record<FollowUpState, number> {
  return { accepted: 0, pending: 0, not_applicable: 0, no_sign_in: 0, kiosk_only: 0 };
}
