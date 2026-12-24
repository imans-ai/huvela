/**
 * The client half of Home cards: what a client entry declares, and how Home joins the cards the
 * server returned with the declared components.
 */
import { describe, expect, it } from 'vitest';
import { arrangeHomeCards } from '../../app/kernel/nav/arrange';
import { defineHomeCard, homeCardsOf } from '../../app/kernel/screens/entry';

const Welcome = { name: 'WelcomeCard' };
const Tasks = { name: 'TasksCard' };

describe('Home cards on the client', () => {
  it('render in the server\'s order with the server\'s data', () => {
    const declared = [defineHomeCard({ id: 'tasks.mine', component: Tasks }), defineHomeCard({ id: 'nav.welcome', component: Welcome, width: 'full' })];
    expect(arrangeHomeCards([{ id: 'nav.welcome', data: { name: 'Oficina Pinhal' } }, { id: 'tasks.mine', data: { open: 2 } }], declared)).toEqual([
      { id: 'nav.welcome', component: Welcome, width: 'full', data: { name: 'Oficina Pinhal' } },
      { id: 'tasks.mine', component: Tasks, width: 'half', data: { open: 2 } },
    ]);
  });

  it('leave out a card the server sent but no client entry declares', () => {
    const declared = [defineHomeCard({ id: 'nav.welcome', component: Welcome })];
    expect(arrangeHomeCards([{ id: 'nav.welcome', data: null }, { id: 'tasks.mine', data: null }], declared).map(card => card.id)).toEqual(['nav.welcome']);
  });

  it('are read from any client entry, which may export none', () => {
    const card = defineHomeCard({ id: 'tasks.mine', component: Tasks });
    expect(homeCardsOf({ homeCards: [card], useTasks: () => null })).toEqual([card]);
    expect(homeCardsOf({})).toEqual([]);
    expect(() => defineHomeCard({ id: 'mine', component: Tasks })).toThrow(/<module>\.<card>/);
  });
});
