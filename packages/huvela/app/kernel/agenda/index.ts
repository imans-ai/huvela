/**
 * Client entry point of the `agenda` kernel module: the DP calendar (ADR 0033). Never imports
 * `server/` (ADR 0010); the response types in `./types` mirror the routes under
 * `/api/huvela/ui/agenda/`.
 *
 * - Reads: `useAgenda(filters)`, `useResponsibilities(legalEntityId)`, `useOrganizationItems(legalEntityId)`.
 * - Changes: `useRemoveOrganizationItem()` and `useRemoveMark()` ask for confirmation first.
 * - Components: `AgendaList` (overdue first, then by week), `AgendaMonth` (the month grid, a list on a
 *   phone), `AgendaItemRow`, `MarkForm`, `ResponsibilityForm`, `OrganizationItemForm`.
 * - Words and grouping: `timingBadge`, `itemTitle`, `holderText`, `scheduleText`, `monthBounds`,
 *   `shiftMonth`.
 * - Home: the card of what is overdue and due this week.
 */
import { defineHomeCard } from '../screens';
import DueThisWeekCard from './DueThisWeekCard.vue';

export { useAgenda, useOrganizationItems, useRemoveMark, useRemoveOrganizationItem, useResponsibilities } from './queries';
export type { AgendaFilters } from './queries';
export { ITEM_KINDS, TIMINGS, holderText, isReference, itemTitle, markText, monthBounds, profileLabel, scheduleText, shiftMonth, timingBadge } from './types';
export type {
  AgendaFamily, AgendaItemView, AgendaView, Completion, DueThisWeekData, Holder, ItemKind, MarkView, OrganizationItemView, OrganizationSchedule,
  ResponsibilitiesView, ResponsibilityRow, SourceReport, Timing,
} from './types';
export { default as AgendaItemRow } from './AgendaItemRow.vue';
export { default as AgendaList } from './AgendaList.vue';
export { default as AgendaMonth } from './AgendaMonth.vue';
export { default as MarkForm } from './MarkForm.vue';
export { default as OrganizationItemForm } from './OrganizationItemForm.vue';
export { default as ResponsibilityForm } from './ResponsibilityForm.vue';

export const homeCards = [defineHomeCard({ id: 'agenda.due-this-week', component: DueThisWeekCard })];
