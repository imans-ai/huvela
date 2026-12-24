/**
 * The `br` Country Pack's implementation of the notifications module's
 * `notifications.contactWindow` port (ADR 0145). Brazil has no statute on the right to disconnect,
 * but a requirement to be available outside working hours is on-call time (TST Súmula 428) and time
 * at the employer's disposal counts as working time (CLT art. 4), so contacting a worker at rest is
 * a fact pattern for those claims. The rule is on
 * and the Organization may relax it; an urgent type may break it.
 *
 * The default window, Monday to Friday from 08:00 to 18:00, is the common commercial day around the
 * eight-hour day of CLT art. 58 with the break of art. 71; it applies only where neither a Work
 * Schedule nor an Establishment setting is known. Not legal advice.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type ContactWindowPort, type WeeklyWindow, contactWindowPort } from '../../../kernel/notifications/ports';
import { type DayOfWeek, LocalTime } from '../../../kernel/time';
import { br } from '../pack';

const WEEKDAYS: readonly DayOfWeek[] = [1, 2, 3, 4, 5];

const commercialDay: WeeklyWindow = WEEKDAYS.map(day => ({ day, from: LocalTime.of(8, 0), to: LocalTime.of(18, 0) }));

const contactWindow: ContactWindowPort = {
  policy: () => ({
    defaultWindow: commercialDay,
    relaxable: true,
    urgentMayBreak: true,
    source: 'CLT arts. 4 and 58; TST Súmula 428',
  }),
};

/** The Contact Window in Brazil: on, relaxable, weekdays 08:00 to 18:00 by default. */
export const brContactWindow = implementPort(br, contactWindowPort, contactWindow, {
  notes: ['huvela.notifications.ports.br_contact_window'],
});
