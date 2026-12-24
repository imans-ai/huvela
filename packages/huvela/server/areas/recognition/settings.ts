/**
 * The Organization's recognition settings: the wall on or off (off: every Recognition stays between
 * its author and recipients), the default preference for people who chose none (`publicly` as
 * shipped), the monthly allowance (1 to 50) and the Celebration scope (`unit | establishment |
 * organization`, default `establishment`). Read with the shipped values while nothing was saved.
 *
 * `settings` also gives holders of `huvela.recognition.configure` what they may see: the
 * Organization's monthly totals and the distribution by Company Value, never a count per person,
 * unit or manager; and the registry notes each country's pack gives about the legal basis of
 * Celebrations.
 */
import { and, count, eq, gte, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../kernel/audit';
import type { CatalogLabels } from '../../kernel/catalog';
import { portFor } from '../../kernel/country';
import { HuvelaError } from '../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../kernel/http';
import { listLegalEntities } from '../../kernel/structure';
import { Instant, LocalDate, TimeZone } from '../../kernel/time';
import {
  ALLOWANCE_MAX, ALLOWANCE_MIN, CELEBRATION_SCOPES, type CelebrationScope, DEFAULT_SETTINGS, PREFERENCES, type Preference,
} from './domain/model';
import { noPermission, refuse } from './errors';
import { RECOGNITION_CONFIGURE, recognitionSettingsKind, recognitionToday } from './kinds';
import { type CelebrationBasisNote, celebrationNotesPort } from './ports';
import { recognitionRecognition, recognitionSettings } from './schema';

export interface RecognitionSettings {
  readonly wallOn: boolean;
  readonly defaultPreference: Preference;
  readonly allowance: number;
  readonly celebrationScope: CelebrationScope;
  /** For `If-Match`; 0 while nothing was saved. */
  readonly version: number;
}

/** The settings in force, or the shipped ones with version 0. */
export async function settingsOf(ctx: OperationContext): Promise<RecognitionSettings> {
  const [row] = await ctx.tx.select().from(recognitionSettings).where(eq(recognitionSettings.organizationId, ctx.organization.id));
  if (!row) return { ...DEFAULT_SETTINGS, version: 0 };
  return { wallOn: row.wallOn, defaultPreference: row.defaultPreference, allowance: row.allowance, celebrationScope: row.celebrationScope, version: row.version };
}

/** Recognitions given in one month, for the Organization. */
export interface MonthTotal {
  /** `YYYY-MM`. */
  readonly month: string;
  readonly total: number;
}

/** Recognitions citing one Company Value over the twelve months, for the Organization. */
export interface ValueTotal {
  readonly code: string | null;
  readonly labels: CatalogLabels | null;
  readonly labelKey: string | null;
  readonly total: number;
}

/** A country's note on the legal basis of Celebrations, for the Legal Entities on its pack. */
export interface CountryNote {
  readonly country: string;
  readonly legalEntities: readonly string[];
  readonly birthday: CelebrationBasisNote;
  readonly workAnniversary: CelebrationBasisNote;
}

export interface RecognitionSettingsView extends RecognitionSettings {
  /** The last twelve months, oldest first, months with none included. */
  readonly months: readonly MonthTotal[];
  readonly values: readonly ValueTotal[];
  readonly notes: readonly CountryNote[];
}

const MONTHS = 12;

async function totals(ctx: OperationContext): Promise<{ months: MonthTotal[]; values: ValueTotal[] }> {
  const first = LocalDate.addMonths(LocalDate.startOfMonth(recognitionToday(ctx)), -(MONTHS - 1));
  const since = Instant.startOfDay(first, TimeZone.utc);
  const scope = and(eq(recognitionRecognition.organizationId, ctx.organization.id), gte(recognitionRecognition.givenAt, since));
  const month = sql<string>`to_char(${recognitionRecognition.givenAt} at time zone 'UTC', 'YYYY-MM')`;
  const byMonth = await ctx.tx.select({ month, total: count() }).from(recognitionRecognition).where(scope).groupBy(month);
  const found = new Map(byMonth.map(row => [row.month, Number(row.total)]));
  const months: MonthTotal[] = [];
  for (let step = 0; step < MONTHS; step += 1) {
    const key = LocalDate.addMonths(first, step).slice(0, 7);
    months.push({ month: key, total: found.get(key) ?? 0 });
  }
  const byValue = await ctx.tx.select({
    code: recognitionRecognition.valueCode,
    labels: sql<CatalogLabels | null>`(array_agg(${recognitionRecognition.valueLabels} order by ${recognitionRecognition.givenAt} desc))[1]`,
    labelKey: sql<string | null>`max(${recognitionRecognition.valueLabelKey})`,
    total: count(),
  }).from(recognitionRecognition).where(scope).groupBy(recognitionRecognition.valueCode);
  const values = byValue
    .map(row => ({ code: row.code, labels: row.labels, labelKey: row.labelKey, total: Number(row.total) }))
    .sort((a, b) => b.total - a.total || (a.code ?? '').localeCompare(b.code ?? ''));
  return { months, values };
}

async function countryNotes(ctx: OperationContext): Promise<CountryNote[]> {
  const on = recognitionToday(ctx);
  const byCountry = new Map<string, string[]>();
  for (const entity of await listLegalEntities(ctx, {})) byCountry.set(entity.country, [...(byCountry.get(entity.country) ?? []), entity.displayName]);
  const notes: CountryNote[] = [];
  for (const [country, legalEntities] of byCountry) {
    try {
      const found = portFor({ country }, celebrationNotesPort, on).notes();
      notes.push({ country, legalEntities, birthday: found.birthday, workAnniversary: found.workAnniversary });
    }
    catch (error) {
      if (!HuvelaError.is(error, 'unsupported')) throw error;
    }
  }
  return notes;
}

/** The settings, the Organization's totals and the countries' notes, for `huvela.recognition.configure`. */
export const settings = defineQuery('recognition.settings', async (ctx, _input: Record<string, never>): Promise<RecognitionSettingsView> => {
  if (!ctx.can(RECOGNITION_CONFIGURE)) throw noPermission(RECOGNITION_CONFIGURE);
  return { ...(await settingsOf(ctx)), ...(await totals(ctx)), notes: await countryNotes(ctx) };
});

export interface SaveSettingsInput {
  readonly wallOn: boolean;
  readonly defaultPreference: Preference;
  readonly allowance: number;
  readonly celebrationScope: CelebrationScope;
}

/** Saves the settings with their audit event; the command and the demo come here. Send the version read (0 the first time). */
export async function writeSettings(ctx: CommandContext, input: SaveSettingsInput): Promise<RecognitionSettings> {
  if (!Number.isInteger(input.allowance) || input.allowance < ALLOWANCE_MIN || input.allowance > ALLOWANCE_MAX) {
    throw refuse('invalid_input', 'allowance_out_of_range', ['allowance'], { min: ALLOWANCE_MIN, max: ALLOWANCE_MAX });
  }
  if (!PREFERENCES.includes(input.defaultPreference)) throw refuse('invalid_input', 'unknown_preference', ['defaultPreference']);
  if (!CELEBRATION_SCOPES.includes(input.celebrationScope)) throw refuse('invalid_input', 'unknown_scope', ['celebrationScope']);
  const [row] = await ctx.tx.select().from(recognitionSettings).where(eq(recognitionSettings.organizationId, ctx.organization.id)).for('update');
  ctx.expectVersion(row?.version ?? 0);
  const values = { wallOn: input.wallOn, defaultPreference: input.defaultPreference, allowance: input.allowance, celebrationScope: input.celebrationScope };
  const [saved] = row
    ? await ctx.tx.update(recognitionSettings).set({ ...values, version: row.version + 1 })
        .where(and(eq(recognitionSettings.organizationId, ctx.organization.id), eq(recognitionSettings.id, row.id))).returning()
    : await ctx.tx.insert(recognitionSettings).values({ organizationId: ctx.organization.id, ...values }).returning();
  const before = row ?? DEFAULT_SETTINGS;
  await recordAuditEvent(ctx, {
    action: 'recognition.settings.saved',
    subject: { kind: recognitionSettingsKind, id: saved!.id },
    changes: [{
      table: recognitionSettings,
      id: saved!.id,
      fields: [
        { column: recognitionSettings.wallOn, from: before.wallOn, to: input.wallOn },
        { column: recognitionSettings.defaultPreference, from: before.defaultPreference, to: input.defaultPreference },
        { column: recognitionSettings.allowance, from: before.allowance, to: input.allowance },
        { column: recognitionSettings.celebrationScope, from: before.celebrationScope, to: input.celebrationScope },
      ],
    }],
  });
  return { wallOn: saved!.wallOn, defaultPreference: saved!.defaultPreference, allowance: saved!.allowance, celebrationScope: saved!.celebrationScope, version: saved!.version };
}

export const saveSettings = defineCommand('recognition.saveSettings', async (ctx, input: SaveSettingsInput): Promise<RecognitionSettings> => {
  if (!ctx.can(RECOGNITION_CONFIGURE)) throw noPermission(RECOGNITION_CONFIGURE);
  return writeSettings(ctx, input);
});
