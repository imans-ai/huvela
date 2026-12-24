/**
 * The columns other groups add to the specialist people list (`/huvela/people`), client side: the
 * cell that shows the value the group's server column (`registerPeopleListColumn`) returned under
 * the same id. Pure: no Nuxt, no Vue runtime.
 */
import type { Component } from 'vue';
import { type FrameContribution, createFrameRegistry } from '../../frames/registry';

/** A column of the people list. The component receives `value` (what the server column returned) and `personId`. */
export interface PeopleColumn extends FrameContribution {
  readonly component: Component;
}

const registry = createFrameRegistry<PeopleColumn>('people-list columns');

export const registerPeopleColumn = (column: PeopleColumn): void => registry.register(column);
export const peopleColumns = (): readonly PeopleColumn[] => registry.list();
