import { createHash } from 'node:crypto';
import { and, eq, inArray, notExists, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { OperationContext } from '../../../kernel/http';
import { groupErrors } from '../configuration/errors';
import { recruitingContactSuppression } from './schema';

export interface PoolContact {
  readonly email?: string | null;
  readonly phone?: string | null;
}

export function normalizePoolContact(input: PoolContact) {
  const email = input.email?.trim().toLowerCase() || null;
  const phone = input.phone?.trim() ? input.phone.replace(/\D/g, '') : null;
  const { refuse } = groupErrors('talent');
  if (email !== null && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw refuse('invalid_input', 'invalid_contact', ['email']);
  if (phone !== null && (phone.length < 7 || phone.length > 15)) throw refuse('invalid_input', 'invalid_contact', ['phone']);
  return { email, phone };
}

export function contactDigests(ctx: OperationContext, contact: PoolContact): string[] {
  return [contact.email ? `email:${contact.email.trim().toLowerCase()}` : null, contact.phone ? `phone:${contact.phone.replace(/\D/g, '')}` : null]
    .flatMap(value => value === null ? [] : [createHash('sha256').update(JSON.stringify(['recruiting.contact.v1', ctx.organization.id, value])).digest('hex')]);
}

export const suppressionInTenant = (ctx: OperationContext) => eq(recruitingContactSuppression.organizationId, ctx.organization.id);

export function notSuppressed(ctx: OperationContext, digests: AnyPgColumn) {
  return notExists(ctx.tx.select({ id: recruitingContactSuppression.id }).from(recruitingContactSuppression)
    .where(and(suppressionInTenant(ctx), sql`${recruitingContactSuppression.digest} = any(${digests})`)));
}

export async function checkSuppression(ctx: OperationContext, digests: string[]): Promise<void> {
  if (digests.length === 0) return;
  const [row] = await ctx.tx.select({ id: recruitingContactSuppression.id }).from(recruitingContactSuppression)
    .where(and(suppressionInTenant(ctx), inArray(recruitingContactSuppression.digest, digests))).limit(1);
  if (row) throw groupErrors('talent').refuse('domain_rule_violated', 'contact_suppressed');
}
