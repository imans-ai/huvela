/**
 * Joins the cards the Home query returned with the components the client entries declared. Pure.
 */
import type { Component } from 'vue';

interface DeclaredCard {
  readonly id: string;
  readonly component: Component;
  readonly width?: 'half' | 'full';
}

/** One card on Home, ready to render. */
export interface ShownHomeCard {
  readonly id: string;
  readonly component: Component;
  readonly width: 'half' | 'full';
  readonly data: unknown;
}

/**
 * The server's cards, in the server's order, each with its component. A card the server returns
 * but no client entry declares (its module's client has not shipped it) is left out.
 */
export function arrangeHomeCards(
  served: readonly { readonly id: string; readonly data: unknown }[],
  declared: readonly DeclaredCard[],
): ShownHomeCard[] {
  const byId = new Map(declared.map(card => [card.id, card]));
  return served.flatMap((card) => {
    const found = byId.get(card.id);
    return found ? [{ id: card.id, component: found.component, width: found.width ?? 'half', data: card.data }] : [];
  });
}

/**
 * How many cards Home shows on a phone before "More" ("at most four cards on a phone"): the welcome
 * card, search, "For you now", and one more. A wide screen shows every card.
 */
export const PHONE_CARD_CAP = 4;

/** Whether the card at `index` is behind "More" on a phone. */
export function behindMore(index: number, expanded: boolean): boolean {
  return !expanded && index >= PHONE_CARD_CAP;
}
