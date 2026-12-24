/**
 * Due work of the `reviews` group: `compensation.releaseDue` releases a review's ready rows on its
 * release date. Declared here; its handler is registered by the group's registration. Internal to
 * the group.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineWorkKind } from '../../../kernel/scheduler';

export const releaseDueWork = defineWorkKind('compensation.releaseDue', z.object({ reviewId: Id.schema }));
