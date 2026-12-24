import { and, asc, desc, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { type ProgramDetails, timeclockProgramRegistration as table } from './schema';

export interface ProgramRegistrationInput {
  readonly legalEntityId: Id;
  readonly program: 'treatment' | 'recorder';
  readonly details: ProgramDetails;
}

/** Append evidence of a release. Saving a registration does not activate a REP-P claim. */
export const saveProgramRegistration = defineCommand('timeclock.saveProgramRegistration', async (ctx, input: ProgramRegistrationInput) => {
  if (!ctx.can('huvela.timeclock.register')) throw new HuvelaError('no_permission');
  await getLegalEntity(ctx, { id: input.legalEntityId });
  const d = input.details;
  if (![d.name, d.release, d.developerName].every(value => value.trim() && value.length <= 150)
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email) || d.email.length > 254
    || !(d.developerKind === 'cpf' ? /^\d{11}$/ : /^\d{14}$/).test(d.developerNumber)) {
    throw new HuvelaError('invalid_input', { details: { rule: 'program_registration_invalid' } });
  }
  const [row] = await ctx.tx.insert(table).values({ ...input, recordedAt: ctx.clock.now(), organizationId: ctx.organization.id }).returning();
  await recordAuditEvent(ctx, {
    action: 'timeclock.program.registered', subject: { kind: 'timeclock_recorder', id: row!.id, legalEntityId: input.legalEntityId },
    changes: [{ table, id: row!.id, fields: [table.program] }],
  });
  return row!;
});

/** Internal integration read after the caller has established the organization-wide inspection scope. */
export function programRegistrations(ctx: OperationContext, legalEntityId: Id) {
  return ctx.tx.select().from(table).where(and(eq(table.organizationId, ctx.organization.id), eq(table.legalEntityId, legalEntityId)))
    .orderBy(asc(table.recordedAt), asc(table.createdAt), asc(table.id));
}

/** Release history for settings, without the developer's taxpayer identification or contact. */
export const programRegistrationSettings = defineQuery('timeclock.programRegistrationSettings', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can('huvela.timeclock.register')) throw new HuvelaError('no_permission');
  const rows = await ctx.tx.select().from(table).where(eq(table.organizationId, ctx.organization.id))
    .orderBy(desc(table.recordedAt), desc(table.id));
  return rows.map(row => ({ id: row.id, legalEntityId: row.legalEntityId, program: row.program, name: row.details.name, release: row.details.release, recordedAt: row.recordedAt }));
});
