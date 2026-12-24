/**
 * The Question Bank: the shipped items (`bank-shipped.ts`) and those the Organization adds, each
 * under a key that never changes meaning.
 *
 * - `bankItems(ctx, {})` lists both, shipped first, with each item's origin and revision.
 * - `saveBankItem(ctx, { key?, theme, themeName?, type, polarity?, text, options?, active? })`
 *   adds an item (its key is `bank.<theme>.<n>`, the next number of its Theme) or corrects one of
 *   the Organization's: a new text raises the revision and keeps the key; a change of type,
 *   polarity, Theme or options is refused, because it changes the meaning and needs a new key. A
 *   shipped item is never changed. Send `If-Match` with the version last read.
 */
import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { SHIPPED_ITEMS, SHIPPED_THEMES } from './bank-shipped';
import type { BankItem, BankItemType, ChoiceOption, Polarity } from './domain/content';
import { CLIMATE_MANAGE, CLIMATE_VIEW, type LocalizedText, actorLabel, bankItemKind, notFound, refuse, requirePermission } from './kinds';
import { climateBankItem } from './schema';

export interface BankItemView extends BankItem {
  readonly origin: 'shipped' | 'organization';
  /** The name of an Organization's own Theme; `null` for a shipped Theme. */
  readonly themeName: LocalizedText | null;
  readonly revision: number;
  /** The record's version, for `If-Match`; `null` for a shipped item. */
  readonly version: number | null;
  readonly id: Id | null;
}

const THEME = /^[a-z][a-z0-9_]{1,39}$/;
const OPTION = /^[a-z][a-z0-9_]{0,39}$/;

const shippedViews: readonly BankItemView[] = SHIPPED_ITEMS.map(item => ({
  key: item.key,
  theme: item.theme,
  type: item.type,
  polarity: item.polarity,
  text: item.text,
  options: item.options ?? [],
  active: true,
  origin: 'shipped',
  themeName: null,
  revision: 1,
  version: null,
  id: null,
}));

type BankRow = typeof climateBankItem.$inferSelect;

const viewOf = (row: BankRow): BankItemView => ({
  key: row.key,
  theme: row.theme,
  type: row.type,
  polarity: row.polarity,
  text: row.text,
  options: row.options,
  active: row.active,
  origin: 'organization',
  themeName: Object.keys(row.themeName).length > 0 ? row.themeName : null,
  revision: row.revision,
  version: row.version,
  id: row.id,
});

async function organizationItems(ctx: OperationContext): Promise<BankRow[]> {
  return ctx.tx.select().from(climateBankItem).where(eq(climateBankItem.organizationId, ctx.organization.id)).orderBy(climateBankItem.key);
}

/** Every bank item by key, shipped and the Organization's: what the design reads. */
export async function bankByKey(ctx: OperationContext): Promise<ReadonlyMap<string, BankItemView>> {
  const all = [...shippedViews, ...(await organizationItems(ctx)).map(viewOf)];
  return new Map(all.map(item => [item.key, item]));
}

export const bankItems = defineQuery('climate.bankItems', async (ctx, _input: Record<string, never>): Promise<readonly BankItemView[]> => {
  if (!ctx.can(CLIMATE_MANAGE)) requirePermission(ctx, CLIMATE_VIEW);
  return [...shippedViews, ...(await organizationItems(ctx)).map(viewOf)];
});

export interface SaveBankItemInput {
  readonly key?: string | null;
  readonly theme: string;
  readonly themeName?: LocalizedText | null;
  readonly type: BankItemType;
  readonly polarity?: Polarity | null;
  readonly text: LocalizedText;
  readonly options?: readonly ChoiceOption[] | null;
  readonly active?: boolean | null;
}

function checkContent(input: SaveBankItemInput): void {
  if (!THEME.test(input.theme)) throw refuse('invalid_input', 'theme_code', ['theme']);
  const shippedTheme = (SHIPPED_THEMES as readonly string[]).includes(input.theme);
  if (!shippedTheme && Object.values(input.themeName ?? {}).every(name => !name.trim())) throw refuse('invalid_input', 'theme_name_required', ['themeName']);
  if (Object.values(input.text).every(text => !text.trim())) throw refuse('invalid_input', 'text_required', ['text']);
  const options = input.options ?? [];
  if (input.type === 'single_choice' || input.type === 'multi_choice') {
    if (options.length < 2) throw refuse('invalid_input', 'two_options', ['options']);
    if (new Set(options.map(option => option.id)).size !== options.length || options.some(option => !OPTION.test(option.id))) {
      throw refuse('invalid_input', 'option_ids', ['options']);
    }
  }
  else if (options.length > 0) throw refuse('invalid_input', 'options_choice_only', ['options']);
  if (input.type === 'nps' && input.polarity === 'negative') throw refuse('invalid_input', 'nps_positive', ['polarity']);
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export const saveBankItem = defineCommand('climate.saveBankItem', async (ctx, input: SaveBankItemInput): Promise<BankItemView> => {
  requirePermission(ctx, CLIMATE_MANAGE);
  checkContent(input);
  const now = ctx.clock.now();
  const by = actorLabel(ctx);
  const options = input.type === 'single_choice' || input.type === 'multi_choice' ? [...(input.options ?? [])] : [];
  const polarity = input.polarity ?? 'positive';
  const themeName = (SHIPPED_THEMES as readonly string[]).includes(input.theme) ? {} : { ...(input.themeName ?? {}) };
  if (input.key) {
    if (SHIPPED_ITEMS.some(item => item.key === input.key)) throw refuse('domain_rule_violated', 'shipped_item', ['key']);
    const [current] = await ctx.tx.select().from(climateBankItem)
      .where(and(eq(climateBankItem.organizationId, ctx.organization.id), eq(climateBankItem.key, input.key)))
      .for('update');
    if (!current) throw notFound('climate_bank_item');
    ctx.expectVersion(current.version);
    if (current.type !== input.type || current.polarity !== polarity || current.theme !== input.theme || !sameJson(current.options.map(option => option.id), options.map(option => option.id))) {
      throw refuse('domain_rule_violated', 'meaning_change_new_key', ['type']);
    }
    const textChanged = !sameJson(current.text, input.text) || !sameJson(current.options, options) || !sameJson(current.themeName, themeName);
    const active = input.active ?? current.active;
    const [row] = await ctx.tx.update(climateBankItem).set({
      text: { ...input.text },
      options,
      themeName,
      active,
      revision: textChanged ? current.revision + 1 : current.revision,
      savedAt: now,
      savedBy: by,
      version: current.version + 1,
    }).where(eq(climateBankItem.id, current.id)).returning();
    await recordAuditEvent(ctx, {
      action: textChanged ? 'climate.bank_item.corrected' : 'climate.bank_item.saved',
      subject: { kind: bankItemKind, id: current.id },
      changes: [{ table: climateBankItem, id: current.id, fields: [{ column: climateBankItem.revision, from: current.revision, to: row!.revision }, { column: climateBankItem.active, from: current.active, to: active }] }],
    });
    return viewOf(row!);
  }
  const existing = await organizationItems(ctx);
  const used = [...SHIPPED_ITEMS.map(item => item.key), ...existing.map(row => row.key)]
    .filter(key => key.startsWith(`bank.${input.theme}.`))
    .map(key => Number(key.slice(`bank.${input.theme}.`.length)))
    .filter(n => Number.isInteger(n));
  const key = `bank.${input.theme}.${Math.max(0, ...used) + 1}`;
  const [row] = await ctx.tx.insert(climateBankItem).values({
    organizationId: ctx.organization.id,
    key,
    theme: input.theme,
    themeName,
    type: input.type,
    polarity,
    text: { ...input.text },
    options,
    active: input.active ?? true,
    savedAt: now,
    savedBy: by,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'climate.bank_item.added',
    subject: { kind: bankItemKind, id: row!.id },
    changes: [{ table: climateBankItem, id: row!.id, fields: [{ column: climateBankItem.key, to: key }] }],
  });
  return viewOf(row!);
});
