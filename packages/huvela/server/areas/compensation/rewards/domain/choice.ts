import { z } from 'zod';
import { HuvelaError } from '../../../../kernel/errors';
import { Id } from '../../../../kernel/ids';

export const choiceCode = z.string().regex(/^[a-z][a-z0-9_-]{0,59}$/);
const quantity = z.string().regex(/^\d{1,12}(?:\.\d{1,4})?$/);
export const programTermsSchema = z.strictObject({
  unit: z.union([z.literal('points'), z.string().regex(/^[A-Z]{3}$/)]),
  wallets: z.array(z.strictObject({ code: choiceCode, limit: quantity, categories: z.array(choiceCode).min(1).max(30) })).min(1).max(20),
  menu: z.array(z.strictObject({ code: choiceCode, planId: Id.schema, option: choiceCode, category: choiceCode, wallet: choiceCode, price: quantity, locked: z.boolean().optional() })).min(1).max(100),
  defaults: z.array(choiceCode).max(100),
});

export type ProgramTerms = z.infer<typeof programTermsSchema>;
export type ChoiceLine = ProgramTerms['menu'][number];

export function refuseChoice(rule: string, code: ConstructorParameters<typeof HuvelaError>[0] = 'domain_rule_violated'): never {
  throw new HuvelaError(code, { details: { rule: `compensation.${rule}` } });
}

function units(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(`${whole}${fraction.padEnd(4, '0')}`);
}

export function priceChoices(raw: ProgramTerms, codes: readonly string[], categories?: readonly string[]): ChoiceLine[] {
  const parsed = programTermsSchema.safeParse(raw);
  if (!parsed.success) refuseChoice('invalid_program', 'invalid_input');
  const terms = parsed.data;
  const wallets = new Map(terms.wallets.map(wallet => [wallet.code, wallet]));
  const menu = new Map(terms.menu.map(line => [line.code, line]));
  if (wallets.size !== terms.wallets.length || menu.size !== terms.menu.length) refuseChoice('duplicate_program_code');
  for (const line of menu.values()) {
    if (!wallets.get(line.wallet)?.categories.includes(line.category)) refuseChoice('wallet_category');
  }
  if (new Set(codes).size !== codes.length || codes.some(code => !menu.has(code))) refuseChoice('invalid_selection');
  const selected = new Set(codes);
  const plans = new Set<string>();
  const spent = new Map<string, bigint>();
  const lines = [];
  for (const line of menu.values()) {
    if (categories && !categories.includes(line.category)) {
      if (selected.has(line.code)) refuseChoice('category_outside_window');
      continue;
    }
    if (!line.locked && !selected.has(line.code)) continue;
    if (plans.has(line.planId)) refuseChoice('multiple_plan_options');
    plans.add(line.planId);
    const total = (spent.get(line.wallet) ?? 0n) + units(line.price);
    const wallet = wallets.get(line.wallet)!;
    if (total > units(wallet.limit)) refuseChoice('wallet_limit');
    spent.set(line.wallet, total);
    lines.push(line);
  }
  return lines;
}
