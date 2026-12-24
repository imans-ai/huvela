/**
 * The `generic` Country Pack's implementation of the notifications module's
 * `notifications.contactWindow` port (ADR 0145): the Contact Window is on and the Organization may
 * relax it; an urgent type may break it. The default window, Monday to Friday from 08:00 to 18:00,
 * applies only where neither a Work Schedule nor an Establishment setting is known.
 *
 * A country whose law forbids contacting a worker during rest gets a pack of its own that says the
 * rule cannot be relaxed: Portugal's would (Código do Trabalho art. 199-A). Until that pack exists,
 * an Organization employing in Portugal should keep the window on.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type ContactWindowPort, type WeeklyWindow, contactWindowPort } from '../../../kernel/notifications/ports';
import { type DayOfWeek, LocalTime } from '../../../kernel/time';
import { generic } from '../pack';

const WEEKDAYS: readonly DayOfWeek[] = [1, 2, 3, 4, 5];

const officeHours: WeeklyWindow = WEEKDAYS.map(day => ({ day, from: LocalTime.of(8, 0), to: LocalTime.of(18, 0) }));

const contactWindow: ContactWindowPort = {
  policy: () => ({
    defaultWindow: officeHours,
    relaxable: true,
    urgentMayBreak: true,
    source: 'ADR 0145: on and configurable without a pack of the country',
  }),
};

/** The Contact Window without a pack of the country: on, relaxable, weekdays 08:00 to 18:00 by default. */
export const genericContactWindow = implementPort(generic, contactWindowPort, contactWindow, {
  notes: ['huvela.notifications.ports.generic_contact_window'],
});
