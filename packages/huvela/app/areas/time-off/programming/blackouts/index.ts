/**
 * The Blackout Period part of operation group `programming`, client side: its queries and commands
 * and the form. Re-exported by the group's entry.
 */
export { useBlackoutPeriods, useEndBlackout, useSaveBlackout } from './queries';
export type { BlackoutBody, BlackoutEffect, BlackoutScope, BlackoutView } from './types';
export { default as BlackoutForm } from './BlackoutForm.vue';
