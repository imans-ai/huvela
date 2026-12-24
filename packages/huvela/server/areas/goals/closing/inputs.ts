import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { initiativeDisposition } from '../plans/follow-up';
import { selfInput, reviewInput, text } from './commands';

export const goalInput = z.object({ goalId: Id.schema });
export const cycleInput = z.object({ cycleId: Id.schema });
export const submitSelf = goalInput.extend({ ...selfInput.shape, initiatives: initiativeDisposition.optional() });
export const submitReview = goalInput.extend({ ...reviewInput.shape, initiatives: initiativeDisposition.optional() });
export const respond = goalInput.extend({ text });
export const reopen = goalInput.extend({ reason: text });
