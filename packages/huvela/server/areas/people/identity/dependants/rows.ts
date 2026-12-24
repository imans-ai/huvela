/**
 * The group's rows as its commands need them: found (and locked) within the Organization, the
 * serving pack's relations and exclusive purposes, and the purpose a Designation names.
 */
import { and, eq } from 'drizzle-orm';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { isDemoOrganization } from '../../../../kernel/seeding';
import type { LocalDate } from '../../../../kernel/time';
import { defaultCountry, identityFor } from '../persons/identity';
import { type Exclusivity, exclusivityOf as purposeExclusivity } from './domain/dependants';
import { notFound, refuse } from './errors';
import { type DesignationPurpose, designationPurpose, designationPurposes } from './ports';
import { peopleDependant, peopleDependantDesignation } from './schema';

export type DependantRow = typeof peopleDependant.$inferSelect;
export type DesignationRow = typeof peopleDependantDesignation.$inferSelect;

export async function findDependant(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<DependantRow> {
  const query = ctx.tx.select().from(peopleDependant)
    .where(and(eq(peopleDependant.organizationId, ctx.organization.id), eq(peopleDependant.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('people_dependant');
  return row;
}

export async function findDesignation(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<DesignationRow> {
  const query = ctx.tx.select().from(peopleDependantDesignation)
    .where(and(eq(peopleDependantDesignation.organizationId, ctx.organization.id), eq(peopleDependantDesignation.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw notFound('people_dependant_designation');
  return row;
}

/** Raises a Dependant's version after a change, for `If-Match`. */
export async function raiseDependantVersion(ctx: CommandContext, row: DependantRow): Promise<number> {
  const version = row.version + 1;
  await ctx.tx.update(peopleDependant).set({ version }).where(eq(peopleDependant.id, row.id));
  return version;
}

/** What the serving pack says about Dependants: its relations and the purposes it marks exclusive. */
export interface DependantRules {
  readonly pack: string;
  readonly relations: readonly { readonly code: string; readonly labelKey: string }[];
  readonly exclusivePurposes: readonly string[];
}

/** The pack serving the Organization's default country (the `generic` one before the first Legal Entity). */
export async function dependantRules(ctx: OperationContext, on: LocalDate): Promise<DependantRules> {
  const serving = identityFor(await defaultCountry(ctx), on);
  return { pack: serving.pack, relations: serving.port.dependantRelations, exclusivePurposes: serving.port.exclusivePurposes };
}

/** The purposes this Organization may designate for: every registered one, the demonstration purpose only on a demo Organization. */
export async function availablePurposes(ctx: OperationContext): Promise<readonly DesignationPurpose[]> {
  const demo = await isDemoOrganization(ctx);
  return designationPurposes().filter(purpose => demo || !purpose.demoOnly);
}

/** The registered purpose of a key, or `unknown_purpose` (also for a demo purpose outside a demo Organization). */
export async function purposeFor(ctx: OperationContext, key: string): Promise<DesignationPurpose> {
  const purpose = designationPurpose(key);
  if (!purpose || (purpose.demoOnly && !(await isDemoOrganization(ctx)))) throw refuse('invalid_input', 'unknown_purpose', ['purpose']);
  return purpose;
}

/** How exclusive a purpose is: the purpose's own word, else `warn` when the pack lists it, else not at all. */
export function exclusivityOf(purpose: DesignationPurpose, rules: DependantRules): Exclusivity | null {
  return purposeExclusivity(purpose.exclusivity, rules.exclusivePurposes.includes(purpose.key));
}
