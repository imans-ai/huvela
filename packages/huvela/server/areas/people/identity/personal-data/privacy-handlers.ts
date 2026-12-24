/**
 * What the group holds about a Person, for an access request (export), and how it is disposed of
 * (erase, called only by the privacy module's disposal path, inside it). Emergency contacts are a
 * third party's data: an export says who they are to the person and redacts their name and
 * phones. A change request's proposed emergency contacts are redacted the same way.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { peopleAddress, peopleChangeRequest, peopleContact, peopleEmergencyContact, peopleImmigration, peopleProfile } from './schema';

const REDACTED = '[redacted: third party]';

/** A row without the keys that say nothing about the Person. */
const without = (row: object, keys: readonly string[]) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));

export async function exportContactAndAddress(ctx: OperationContext, personId: Id) {
  const contact = await ctx.tx.select().from(peopleContact)
    .where(and(eq(peopleContact.organizationId, ctx.organization.id), eq(peopleContact.subjectId, personId)))
    .orderBy(asc(peopleContact.recordedAt));
  const addresses = await ctx.tx.select().from(peopleAddress)
    .where(and(eq(peopleAddress.organizationId, ctx.organization.id), eq(peopleAddress.personId, personId)))
    .orderBy(asc(peopleAddress.recordedAt));
  const immigration = await ctx.tx.select().from(peopleImmigration)
    .where(and(eq(peopleImmigration.organizationId, ctx.organization.id), eq(peopleImmigration.personId, personId)))
    .orderBy(asc(peopleImmigration.createdAt));
  return {
    contact: contact.map(row => without(row, ['organizationId'])),
    addresses: addresses.map(row => without(row, ['organizationId'])),
    immigration: immigration.map(row => without(row, ['organizationId'])),
  };
}

export async function eraseContactAndAddress(ctx: OperationContext, personId: Id): Promise<void> {
  await ctx.tx.delete(peopleContact).where(and(eq(peopleContact.organizationId, ctx.organization.id), eq(peopleContact.subjectId, personId)));
  await ctx.tx.delete(peopleAddress).where(and(eq(peopleAddress.organizationId, ctx.organization.id), eq(peopleAddress.personId, personId)));
  await ctx.tx.delete(peopleImmigration).where(and(eq(peopleImmigration.organizationId, ctx.organization.id), eq(peopleImmigration.personId, personId)));
}

export async function exportProfile(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(peopleProfile)
    .where(and(eq(peopleProfile.organizationId, ctx.organization.id), eq(peopleProfile.personId, personId)));
  return rows.map(row => without(row, ['organizationId']));
}

export async function eraseProfile(ctx: OperationContext, personId: Id): Promise<void> {
  await ctx.tx.delete(peopleProfile).where(and(eq(peopleProfile.organizationId, ctx.organization.id), eq(peopleProfile.personId, personId)));
}

export async function exportEmergencyContacts(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(peopleEmergencyContact)
    .where(and(eq(peopleEmergencyContact.organizationId, ctx.organization.id), eq(peopleEmergencyContact.personId, personId)))
    .orderBy(asc(peopleEmergencyContact.position));
  return rows.map(row => ({ position: row.position, relation: row.relation, name: REDACTED, phone: REDACTED, otherPhone: row.otherPhone ? REDACTED : null }));
}

export async function eraseEmergencyContacts(ctx: OperationContext, personId: Id): Promise<void> {
  await ctx.tx.delete(peopleEmergencyContact).where(and(eq(peopleEmergencyContact.organizationId, ctx.organization.id), eq(peopleEmergencyContact.personId, personId)));
}

/** A request's proposed values, with a third party's data redacted. */
function redactedProposal(group: string, proposed: Record<string, unknown> | null): Record<string, unknown> | null {
  if (proposed === null || group !== 'emergency_contacts') return proposed;
  const contacts = (proposed.contacts ?? []) as { relation?: string }[];
  return { contacts: contacts.map(contact => ({ relation: contact.relation ?? null, name: REDACTED, phone: REDACTED })) };
}

export async function exportChangeRequests(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(peopleChangeRequest)
    .where(and(eq(peopleChangeRequest.organizationId, ctx.organization.id), eq(peopleChangeRequest.personId, personId)))
    .orderBy(asc(peopleChangeRequest.createdAt));
  return rows.map(row => ({
    ...without(row, ['organizationId', 'proposedIdentity', 'proposedDirectory', 'requesterUserId']),
    proposed: redactedProposal(row.fieldGroup, row.proposedIdentity ?? row.proposedDirectory ?? null),
  }));
}

export async function eraseChangeRequests(ctx: OperationContext, personId: Id): Promise<void> {
  await ctx.tx.delete(peopleChangeRequest).where(and(eq(peopleChangeRequest.organizationId, ctx.organization.id), eq(peopleChangeRequest.personId, personId)));
}
