/**
 * Operation group `appointments` of the `services` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/services/index.ts`), which lists one line
 * per group.
 */
export { registerAppointmentType } from './ports';
export { saveAppointmentType, saveAvailability, saveBlock } from './store';
export { book, convene, reschedule, cancelAppointment, recordOutcome } from './lifecycle';
export { slots, myAppointments, deskCalendar, appointmentOffer, appointmentTypeSettings, appointmentCalendarFile } from './reads';
export * as appointmentInputs from './inputs';
export { appointmentRetention } from './privacy';
export { APPOINTMENT_CLASSES } from './terms';
