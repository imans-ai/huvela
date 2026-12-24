/**
 * A person's own recognition preferences: "show recognitions I receive" (`publicly | ask_me_first |
 * only_to_me`; none chosen: the Organization's default) and how their work anniversary is shown
 * (`shown | hidden_number | off`). A choice applies to Recognitions given from then on, and to
 * those still waiting for the person's Host User; one already public is removed with `hideMine`.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { linkedPersonOf } from '../../kernel/access';
import { recordAuditEvent } from '../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { ANNIVERSARY_DISPLAYS, type AnniversaryDisplay, PREFERENCES, type Preference } from './domain/model';
import { noPermission, notYours, refuse } from './errors';
import { RECOGNITION_USE, recognitionPreferenceKind } from './kinds';
import { recognitionPreference } from './schema';

export interface StoredPreference {
  /** `null`: none chosen, the Organization's default applies. */
  readonly show: Preference | null;
  readonly anniversary: AnniversaryDisplay;
  /** For `If-Match`; 0 while the person chose nothing. */
  readonly version: number;
}

const NONE: StoredPreference = { show: null, anniversary: 'shown', version: 0 };

/** The stored preferences of some Persons; a Person who chose nothing gets the defaults. */
export async function preferencesOf(ctx: OperationContext, personIds: readonly Id[]): Promise<Map<Id, StoredPreference>> {
  const ids = [...new Set(personIds)];
  const out = new Map<Id, StoredPreference>(ids.map(id => [id, NONE]));
  if (ids.length === 0) return out;
  const rows = await ctx.tx.select().from(recognitionPreference)
    .where(and(eq(recognitionPreference.organizationId, ctx.organization.id), inArray(recognitionPreference.personId, ids)));
  for (const row of rows) out.set(row.personId, { show: row.show, anniversary: row.anniversary, version: row.version });
  return out;
}

export interface SetPreferenceInput {
  /** `null`: back to the Organization's default; absent: unchanged. */
  readonly show?: Preference | null;
  /** Absent: unchanged. */
  readonly anniversary?: AnniversaryDisplay;
}

/** Writes a Person's preferences with their audit event; the command and the demo come here. */
export async function writePreference(ctx: CommandContext, personId: Id, input: SetPreferenceInput): Promise<StoredPreference> {
  if (input.show !== undefined && input.show !== null && !PREFERENCES.includes(input.show)) throw refuse('invalid_input', 'unknown_preference', ['show']);
  if (input.anniversary !== undefined && !ANNIVERSARY_DISPLAYS.includes(input.anniversary)) throw refuse('invalid_input', 'unknown_anniversary', ['anniversary']);
  const [row] = await ctx.tx.select().from(recognitionPreference)
    .where(and(eq(recognitionPreference.organizationId, ctx.organization.id), eq(recognitionPreference.personId, personId))).for('update');
  ctx.expectVersion(row?.version ?? 0);
  const show = input.show === undefined ? (row?.show ?? null) : input.show;
  const anniversary = input.anniversary ?? row?.anniversary ?? 'shown';
  const [saved] = row
    ? await ctx.tx.update(recognitionPreference).set({ show, anniversary, version: row.version + 1 })
        .where(eq(recognitionPreference.id, row.id)).returning()
    : await ctx.tx.insert(recognitionPreference).values({ organizationId: ctx.organization.id, personId, show, anniversary }).returning();
  await recordAuditEvent(ctx, {
    action: 'recognition.preference.set',
    subject: { kind: recognitionPreferenceKind, id: saved!.id, personId },
    changes: [{
      table: recognitionPreference,
      id: saved!.id,
      fields: [
        { column: recognitionPreference.show, from: row?.show ?? null, to: show },
        { column: recognitionPreference.anniversary, from: row?.anniversary ?? null, to: anniversary },
      ],
    }],
  });
  return { show: saved!.show, anniversary: saved!.anniversary, version: saved!.version };
}

/** The viewer sets their own preferences (send the version read, 0 the first time). */
export const setPreference = defineCommand('recognition.setPreference', async (ctx, input: SetPreferenceInput): Promise<StoredPreference> => {
  if (!ctx.can(RECOGNITION_USE)) throw noPermission(RECOGNITION_USE);
  const personId = await linkedPersonOf(ctx);
  if (!personId) throw notYours('not_linked');
  return writePreference(ctx, personId, input);
});
