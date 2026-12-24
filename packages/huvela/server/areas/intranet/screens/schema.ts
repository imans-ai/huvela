/**
 * Tables of operation group `screens` of the `intranet` area, in the `huvela` schema (ADR 0013),
 * prefixed `intranet_`. Re-exported by the area's `schema.ts`.
 *
 * - `intranet_notice_screen`: what the intranet keeps about a Device enrolled as a Notice Screen
 *   (ADR 0173): the Audience it is declared for (by default the people of its Establishment), the
 *   language it shows and how long each announcement stays on screen. The Device, its Establishment
 *   and the Audience version are other modules' rows, stored as opaque ids. It holds no personal
 *   data: a Notice Screen identifies nobody.
 */
import { integer, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { idColumn, tenantTable } from '../../../db/schema/columns';

export const intranetNoticeScreen = tenantTable('intranet_notice_screen', {
  /** The Device, in the `devices` kernel. */
  deviceId: idColumn('device_id').notNull(),
  /** The Device's Establishment, copied at enrolment. */
  establishmentId: idColumn('establishment_id').notNull(),
  /** The Audience version the screen is declared for, in the `audience` kernel. */
  audienceVersionId: idColumn('audience_version_id').notNull(),
  /** The language variant shown, when the announcement has it (else the authoritative one). */
  locale: text('locale').notNull().default('pt-br'),
  /** How long each announcement stays on screen. */
  rotationSeconds: integer('rotation_seconds').notNull().default(20),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('intranet_notice_screen_device_unique').on(table.organizationId, table.deviceId),
]);
