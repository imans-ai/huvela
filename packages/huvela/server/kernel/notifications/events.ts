/**
 * The event the notifications module publishes for itself: a row has external channels to deliver.
 * Its own subscriber (`delivery.ts`) delivers them after the commit. Data holds the reference only.
 */
import { z } from 'zod';
import { Id } from '../ids';
import { defineEventType } from '../outbox';

export const notificationEmitted = defineEventType('notifications.notification.emitted.v1', z.object({ notificationId: Id.schema }));
