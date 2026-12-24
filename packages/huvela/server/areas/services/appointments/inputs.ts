import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { termsInput } from './terms';

export { availabilityInput as availability, blockInput as block } from './store';
export { slotsInput as slots, rangeInput as range } from './reads';
export { bookingInput as booking, rescheduleInput as reschedule, cancelInput as cancel, outcomeInput as outcome } from './lifecycle';
export const type = termsInput.extend({ audience: z.unknown().optional() });
export const empty = z.object({});
export const byId = z.object({ id: Id.schema });
