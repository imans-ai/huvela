/**
 * Composition registration of operation group `appointments` of the `services` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/services.ts`, in the group order.
 */
import { movementApplied, relationshipCancelled } from '../../areas/people';
import { bookExamAppointment, recordExamAppointmentOutcome } from '../../areas/occupational-health';
import { appointmentNotices, appointmentReminder, cancelAfterRelationship, onAppointmentReminder } from '../../areas/services/appointments/lifecycle';
import { appointmentKinds } from '../../areas/services/appointments/store';
import { appointmentsForYou } from '../../areas/services/appointments/reads';
import { subjectKinds } from '../../kernel/ids';
import { registerForYouSource } from '../../kernel/nav';
import { registerNotificationType } from '../../kernel/notifications';
import { subscribe } from '../../kernel/outbox';
import { registerWorkHandler } from '../../kernel/scheduler';
import { registerItemClock } from '../../kernel/privacy';
import { appointmentRetention, registerAppointmentType } from '../../areas/services';

export function register(): void {
  registerAppointmentType({ key: 'occupational-health.exam', desk: 'occupational_health', label: 'Occupational health appointment',
    minutes: 30, modes: ['in_person'], dataClass: 'health_occupational', ownerModule: 'occupational-health',
    onBooking: bookExamAppointment, onOutcome: recordExamAppointmentOutcome });
  for (const kind of appointmentKinds) subjectKinds.register(kind, 'services');
  registerItemClock(appointmentRetention);
  for (const notice of Object.values(appointmentNotices)) registerNotificationType(notice);
  registerForYouSource(appointmentsForYou);
  registerWorkHandler(appointmentReminder, onAppointmentReminder);
  subscribe(movementApplied, { name: 'services.cancelAppointmentsOnTermination', async handle(ctx, { data }) {
    if (data.type === 'termination') await cancelAfterRelationship(ctx, data.relationshipId, data.effectiveDate);
  } });
  subscribe(relationshipCancelled, { name: 'services.cancelAppointmentsOnRelationshipCancellation', handle: (ctx, { data }) => cancelAfterRelationship(ctx, data.relationshipId) });
}
