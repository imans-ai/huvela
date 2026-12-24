/**
 * The agenda's Inbox source ("when the Inbox exists, the agenda registers as one of its sources"):
 * the items the viewer answers for that are due within seven days or overdue, read exactly as the
 * DP calendar reads them (access applied before anything is counted). A missed item cannot be acted
 * on any more and stays on the calendar only. Each item links to its owner's page, or to the
 * calendar filtered to the viewer's items.
 */
import type { OperationContext } from '../http';
import type { InboxSource, InboxSourceItem } from '../inbox';
import { LocalDate, TimeZone, today } from '../time';
import { DUE_SOON_DAYS } from './domain/agenda';
import { AGENDA_PAGE, AGENDA_VIEW } from './kinds';
import { type AgendaItemView, agendaItems } from './read';

/** How far back an overdue item still waits in the Inbox, as in the digest. */
const LOOK_BACK_MONTHS = 3;

async function mine(ctx: OperationContext): Promise<readonly AgendaItemView[]> {
  const day = today(ctx.clock, TimeZone.utc);
  const view = await agendaItems(ctx, {
    from: LocalDate.addMonths(day, -LOOK_BACK_MONTHS),
    to: LocalDate.addDays(day, DUE_SOON_DAYS + 1),
    responsible: 'me',
    timing: ['due_soon', 'overdue'],
  });
  return view.items;
}

const asInboxItem = (item: AgendaItemView): InboxSourceItem => ({
  id: item.id,
  titleKey: item.titleKey,
  params: item.params,
  dueOn: item.due,
  overdue: item.timing === 'overdue',
  link: item.link ?? `${AGENDA_PAGE}?responsible=me`,
  detail: { family: item.family, familyLabelKey: item.familyLabelKey, legalEntityName: item.legalEntityName, restricted: item.restricted },
});

export const agendaInboxSource: InboxSource = {
  key: 'agenda.due_items',
  kind: 'work',
  permission: AGENDA_VIEW,
  async pending(ctx) {
    return (await mine(ctx)).map(asInboxItem);
  },
  async count(ctx) {
    const items = await mine(ctx);
    return { total: items.length, overdue: items.filter(item => item.timing === 'overdue').length };
  },
};
