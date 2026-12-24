/**
 * The "My team" badge slot: another group contributes a badge per report (completeness, pending
 * requests) without editing the page. The component receives `relationshipId` and renders nothing
 * when it has nothing to say.
 *
 * ```ts
 * registerTeamBadge({ id: 'requirements-completeness.incomplete', order: 10, component: IncompleteBadge });
 * ```
 */
import type { Component } from 'vue';

export interface TeamBadge {
  /** `<group>.<name>`. */
  readonly id: string;
  readonly order?: number;
  /** Receives the prop `relationshipId: string`. */
  readonly component: Component;
}

const badges: TeamBadge[] = [];

/** Registers a badge; registering an id again replaces the earlier entry in place. */
export function registerTeamBadge(badge: TeamBadge): void {
  const index = badges.findIndex(item => item.id === badge.id);
  if (index === -1) badges.push(badge);
  else badges[index] = badge;
}

/** The registered badges, by `order`, then registration order. */
export function teamBadges(): readonly TeamBadge[] {
  return badges
    .map((badge, index) => ({ badge, index }))
    .sort((a, b) => (a.badge.order ?? 0) - (b.badge.order ?? 0) || a.index - b.index)
    .map(item => item.badge);
}
