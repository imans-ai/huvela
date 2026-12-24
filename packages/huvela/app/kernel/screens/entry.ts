/**
 * What a client entry point (`app/kernel/<module>/index.ts`, `app/areas/<area>/index.ts`) may
 * export for the app to collect. Pure types and helpers: no Nuxt, no Vue runtime.
 *
 * Composables and components are imported by name by the pages that use them. What the app
 * collects from every entry is listed here; the frames that collect them read the seeded list
 * `app/client-entries.ts`, so a module only fills its own entry.
 */
import type { Component } from 'vue';

/**
 * The client half of a Home card. The server half (Permission, visibility, data) is registered
 * under the same id with `registerHomeCard` from `server/kernel/nav`. The component receives the
 * server's data as its `data` prop and renders one `UCard` with an `ImansSectionHeader`.
 */
export interface HomeCard {
  /** `<module>.<card>`, as on the server. */
  readonly id: string;
  readonly component: Component;
  /** `full` spans the Home grid; `half` (default) takes one column on a wide screen. */
  readonly width?: 'half' | 'full';
}

/** Collected from every client entry. */
export interface ClientEntry {
  /** `export const homeCards = [defineHomeCard({ id, component })];` */
  readonly homeCards?: readonly HomeCard[];
}

const CARD_ID = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/;

/** Types and checks the client half of a Home card. */
export function defineHomeCard(card: HomeCard): HomeCard {
  if (!CARD_ID.test(card.id)) throw new Error(`Home card id ${card.id} must be <module>.<card>, such as tasks.mine`);
  return Object.freeze({ ...card });
}

/** The Home cards a client entry exports, if any (an entry is any module namespace). */
export function homeCardsOf(entry: object): readonly HomeCard[] {
  const cards = (entry as ClientEntry).homeCards;
  return Array.isArray(cards) ? cards : [];
}
