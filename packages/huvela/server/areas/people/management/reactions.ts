/**
 * How the group follows changes recorded elsewhere that can alter `managerOf`: an applied Movement
 * (a hire, a transfer, a reporting change, a termination: Assignment, Reporting Line and status
 * rows), a cancelled relationship and a change to the unit tree. Each rebuilds the projection from
 * the change's effective date under the organisation-design lock, publishes
 * `people.management.changed.v1` when a manager changed, and records one audit event per report
 * concerned. Handlers are idempotent: a second delivery rebuilds the same rows and finds no change.
 */
import type { CommandContext } from '../../../kernel/http';
import type { Id, SubjectRef } from '../../../kernel/ids';
import type { OutboxEvent } from '../../../kernel/outbox';
import type { LocalDate } from '../../../kernel/time';
import { lockOrganisationDesign } from '../../org';
import { afterManagementChange } from './changes';

async function follow(ctx: CommandContext, input: { from: LocalDate; subject: SubjectRef; unitIds?: readonly Id[] }): Promise<void> {
  await lockOrganisationDesign(ctx);
  await afterManagementChange(ctx, { ...input, audit: true });
}

export async function onMovementApplied(ctx: CommandContext, event: OutboxEvent<{ relationshipId: Id; effectiveDate: LocalDate }>): Promise<void> {
  await follow(ctx, { from: event.data.effectiveDate, subject: event.subject });
}

export async function onRelationshipCancelled(ctx: CommandContext, event: OutboxEvent<{ relationshipId: Id; startDate: LocalDate }>): Promise<void> {
  await follow(ctx, { from: event.data.startDate, subject: event.subject });
}

export async function onUnitChanged(ctx: CommandContext, event: OutboxEvent<{ unitId: Id; effectiveDate: LocalDate }>): Promise<void> {
  await follow(ctx, { from: event.data.effectiveDate, subject: event.subject, unitIds: [event.data.unitId] });
}
