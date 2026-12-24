/**
 * What the agenda module registers at boot, called from its composition file: its subject kinds,
 * the capability its reads run under (no self or reporting-line reach: the calendar is a specialist
 * view, read through Grants), its Notification types, the handler of the daily digest, the Home card,
 * its Inbox source and, for each pack that ships one, the statutory calendar as a non-authoritative
 * source.
 */
import { registerCapability } from '../access';
import type { StatutoryDataset } from '../country';
import { subjectKinds } from '../ids';
import { registerInboxSource } from '../inbox';
import { defineHomeCard, registerHomeCard } from '../nav';
import { registerNotificationType } from '../notifications';
import { registerWorkHandler } from '../scheduler';
import { runDigest } from './digest';
import { agendaInboxSource } from './inbox-source';
import { AGENDA_VIEW, agendaDigestKind, agendaItemKind, agendaMarkKind, agendaOrganizationItemKind, agendaResponsibilityKind } from './kinds';
import { digestType, statutoryOverdueType } from './notices';
import type { StatutoryCalendarContent } from './ports';
import { dueThisWeek } from './read';
import { registerAgendaSource } from './registry';
import { statutoryCalendarSource } from './statutory';
import { digestWork } from './work';

/** Home: what is overdue and due this week, for whoever reads the DP calendar. */
const dueThisWeekCard = defineHomeCard({
  id: 'agenda.due-this-week',
  order: 40,
  permission: AGENDA_VIEW,
  data: async ctx => dueThisWeek(ctx),
});

export function registerAgenda(options: { statutoryCalendars?: readonly StatutoryDataset<StatutoryCalendarContent>[] } = {}): void {
  for (const kind of [agendaOrganizationItemKind, agendaResponsibilityKind, agendaMarkKind, agendaItemKind, agendaDigestKind]) subjectKinds.register(kind, 'agenda');
  registerCapability(AGENDA_VIEW, { owner: 'agenda', self: 'none', manager: 'none' });
  for (const type of [digestType, statutoryOverdueType]) registerNotificationType(type);
  registerWorkHandler(digestWork, (ctx, work) => runDigest(ctx, work.payload));
  registerHomeCard(dueThisWeekCard);
  registerInboxSource(agendaInboxSource);
  for (const calendar of options.statutoryCalendars ?? []) registerAgendaSource(statutoryCalendarSource(calendar));
}
