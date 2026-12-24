/**
 * Who holds something (ADR 0084), resolved once per command from the modules that own the facts: an
 * Employment Relationship (its Person and Legal Entity from the people area, whatever its record
 * state, so a pre-hire can have equipment reserved and delivered on the first day) or a Work
 * Location (its Legal Entity from the structure module), with an optional responsible relationship.
 * Also the "journey card" a Custodian sees about a holder: the everyday name, the Job, the unit and
 * the start date, nothing else.
 */
import type { PermissionCode } from '@imans/app-kit';
import { authorize } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { getLegalEntity, getWorkLocation } from '../../../kernel/structure';
import type { LocalDate } from '../../../kernel/time';
import { resolveStructure } from '../../org';
import { ASSIGNMENT_GROUP, type AssignmentFact, WORK_SETTING_GROUP, type WorkSettingFact, facts, factsMany } from '../../people';
import type { HolderKind } from './domain/model';
import { noPermission, notFound } from './errors';

/** A holder as a command receives it. */
export type HolderInput
  = | { readonly kind: 'relationship'; readonly relationshipId: Id }
    | { readonly kind: 'work_location'; readonly workLocationId: Id; readonly responsibleRelationshipId?: Id | null };

/** A holder with the anchors every row about it stores. */
export interface Holder {
  readonly holderKind: HolderKind;
  readonly relationshipId: Id | null;
  readonly personId: Id | null;
  readonly legalEntityId: Id;
  readonly workLocationId: Id | null;
  readonly responsibleRelationshipId: Id | null;
}

/** The anchors of an Employment Relationship: its Person and Legal Entity, and its kind and number. */
export async function relationshipAnchors(ctx: OperationContext, relationshipId: Id, on: LocalDate): Promise<{ personId: Id; legalEntityId: Id; kind: string; registrationNumber: string | null }> {
  const found = await facts(ctx, { relationshipId, date: on, groups: [] }).catch(() => null);
  if (!found) throw notFound('employment_relationship');
  return { personId: found.personId, legalEntityId: found.legalEntityId, kind: found.kind, registrationNumber: found.registrationNumber };
}

/** Resolves a holder input to its anchors; a Work Location without a Legal Entity takes `fallbackLegalEntityId`. */
export async function resolveHolder(ctx: OperationContext, input: HolderInput, on: LocalDate, fallbackLegalEntityId?: Id): Promise<Holder> {
  if (input.kind === 'relationship') {
    const anchors = await relationshipAnchors(ctx, input.relationshipId, on);
    return { holderKind: 'relationship', relationshipId: input.relationshipId, personId: anchors.personId, legalEntityId: anchors.legalEntityId, workLocationId: null, responsibleRelationshipId: null };
  }
  const place = await getWorkLocation(ctx, { id: input.workLocationId }).catch(() => null);
  if (!place) throw notFound('work_location');
  const legalEntityId = place.legalEntityId ?? fallbackLegalEntityId ?? null;
  if (legalEntityId === null) throw notFound('work_location');
  const responsible = input.responsibleRelationshipId ?? null;
  if (responsible !== null) await relationshipAnchors(ctx, responsible, on);
  return { holderKind: 'work_location', relationshipId: null, personId: null, legalEntityId, workLocationId: place.id, responsibleRelationshipId: responsible };
}

/**
 * Before a write about a holder: a relationship holder goes through the access module (outside the
 * population or about oneself is refused); a Work Location holder needs the Host Permission only.
 */
export async function authorizeHolder(ctx: OperationContext, capability: PermissionCode, holder: Pick<Holder, 'personId' | 'relationshipId' | 'legalEntityId'>): Promise<void> {
  if (holder.personId === null) {
    if (!ctx.can(capability)) throw noPermission(capability);
    return;
  }
  await authorize(ctx, {
    capability,
    subject: { personId: holder.personId, relationshipId: holder.relationshipId, legalEntityId: holder.legalEntityId },
    classes: ['employment'],
  });
}

/** What a Custodian sees about a holder. */
export interface HolderCard {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly name: string | null;
  readonly jobTitle: string | null;
  readonly unitName: string | null;
  readonly startDate: LocalDate | null;
}

/** The journey cards of several relationships on a date, keyed by relationship. */
export async function holderCards(ctx: OperationContext, relationshipIds: readonly Id[], on: LocalDate): Promise<ReadonlyMap<Id, HolderCard>> {
  const ids = [...new Set(relationshipIds)];
  const out = new Map<Id, HolderCard>();
  if (ids.length === 0) return out;
  const read = await factsMany(ctx, { relationshipIds: ids, date: on, groups: [ASSIGNMENT_GROUP] });
  const names = await people(ctx).displayNames(ctx, { personIds: [...read.values()].map(row => row.personId), purpose: 'everyday' });
  const assignments = new Map<Id, AssignmentFact>();
  for (const row of read.values()) {
    const reading = row.groups[ASSIGNMENT_GROUP];
    if (reading?.state === 'known') assignments.set(row.relationshipId, reading.value as AssignmentFact);
  }
  const structure = await resolveStructure(ctx, {
    on,
    unitIds: [...assignments.values()].map(value => value.unitId),
    jobIds: [...assignments.values()].map(value => value.jobId),
  });
  for (const row of read.values()) {
    const assignment = assignments.get(row.relationshipId);
    const employment = await people(ctx).employment(ctx, { relationshipId: row.relationshipId });
    out.set(row.relationshipId, {
      relationshipId: row.relationshipId,
      personId: row.personId,
      name: names.get(row.personId) ?? null,
      jobTitle: assignment ? structure.jobs[assignment.jobId]?.label ?? null : null,
      unitName: assignment ? structure.units[assignment.unitId]?.label ?? null : null,
      startDate: employment?.start ?? null,
    });
  }
  return out;
}

/** The Legal Entity's name and country, for documents. */
export async function legalEntityFacts(ctx: OperationContext, legalEntityId: Id): Promise<{ name: string; country: string | null }> {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  return { name: entity.legalName, country: entity.country };
}

/** The work setting and assignment of a relationship on a date, each possibly `unknown`, for Kits. */
export async function placementFacts(ctx: OperationContext, relationshipId: Id, on: LocalDate): Promise<{ setting: WorkSettingFact | 'unknown'; assignment: AssignmentFact | 'unknown' }> {
  const found = await facts(ctx, { relationshipId, date: on, groups: [WORK_SETTING_GROUP, ASSIGNMENT_GROUP] });
  const setting = found.groups[WORK_SETTING_GROUP];
  const assignment = found.groups[ASSIGNMENT_GROUP];
  return {
    setting: setting?.state === 'known' ? setting.value as WorkSettingFact : 'unknown',
    assignment: assignment?.state === 'known' ? assignment.value as AssignmentFact : 'unknown',
  };
}
