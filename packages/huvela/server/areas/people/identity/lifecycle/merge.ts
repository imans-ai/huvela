/**
 * The reviewed merge of two Persons (ADR 0014): `mergePreview` shows HR what would be compared and
 * moved, `mergePersons` does it.
 *
 * A merge re-points every reference to the absorbed Person through the people port's re-pointing
 * registry (each kernel module's and area's part, this area's own included), in one transaction and
 * in boot order; keeps both histories; marks the absorbed Person as a tombstone pointing at the
 * survivor; records an immutable `people_merge` row, an audit event and `people.person.merged.v1`;
 * and has no inverse. It is refused when unique Identifiers conflict, when both Persons are linked
 * to a Host User, for a Person merged already, and when the viewer does not reach every
 * relationship of both Persons under `huvela.people.merge` (a Grant-only capability): neither the
 * preview nor the merge reveals a record the viewer could not otherwise read.
 */
import { and, count, eq } from 'drizzle-orm';
import { linkedUserOf } from '../../../../kernel/access';
import { recordAuditEvent } from '../../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { publish } from '../../../../kernel/outbox';
import { mergeRepoints } from '../../../../kernel/people-port';
import type { LocalDate } from '../../../../kernel/time';
import { readAboutRelationships } from '../../relationships/core/access';
import { peopleRelationship } from '../../relationships/core/schema';
import { civilIdentityNow } from '../persons/civil-identity';
import { outsidePopulation } from '../persons/errors';
import { identityFor } from '../persons/identity';
import { personKind, personToday } from '../persons/kinds';
import { displayNames } from '../persons/names';
import { findPerson, raiseVersion } from '../persons/person-rows';
import { authorizeAboutPerson, readAboutPersons } from '../persons/reach';
import { peopleCivilIdentity, peoplePerson } from '../persons/schema';
import { type MergeIdentifier, type MergeRefusal, type MergeSide, identifiersToMove, mergeRefusals } from './domain/merge';
import { refuse } from './errors';
import { personMerged } from './events';
import { personMergeKind } from './kinds';
import { identifiersInForce } from './repoint';
import { reactivateRecord, stagesOf } from './retention';
import { peopleMerge } from './schema';

const CAPABILITY = 'huvela.people.merge';

export type { MergeRefusal, MergeRefusalRule } from './domain/merge';

/** How an Identifier of one side compares with the other side's: never its value. */
export interface SchemeComparison {
  readonly scheme: string;
  /** The scheme's name, from the pack serving its issuing country. */
  readonly labelKey: string | null;
  readonly issuingCountry: string;
  /** `same`: the other side holds this value; `differs`: it holds another value of the scheme; `only_here`: it holds none. */
  readonly match: 'same' | 'differs' | 'only_here';
}

export interface MergeRelationshipView {
  readonly id: Id;
  readonly legalEntityId: Id;
  /** Left out when the viewer does not read `employment`. */
  readonly kind?: string;
  readonly recordState?: string;
  readonly start?: LocalDate;
  readonly end?: LocalDate | null;
}

/** One side of a merge, with only what is needed to compare. */
export interface MergeSideView {
  readonly personId: Id;
  /** The Person's version: send the absorbed Person's to merge. */
  readonly version: number;
  readonly displayName: string;
  readonly personCode: string | null;
  /** Left out when the viewer does not read `personal_identity`. */
  readonly birthDate?: LocalDate | null;
  /** Whether a Host User signs in as this Person. */
  readonly linked: boolean;
  readonly schemes: readonly SchemeComparison[];
  readonly relationships: readonly MergeRelationshipView[];
}

export interface MergePreview {
  readonly survivor: MergeSideView;
  readonly absorbed: MergeSideView;
  /** What the merge would move from the absorbed Person, and the modules whose references it re-points. */
  readonly moves: { readonly relationships: number; readonly identifiers: number; readonly modules: readonly string[] };
  /** Why it would be refused; empty when it may go ahead. */
  readonly refusals: readonly MergeRefusal[];
}

interface HeaderRow {
  readonly id: Id;
  readonly [field: string]: unknown;
}

/** The Person's header inside the viewer's population under the merge capability, or the no-access state. */
async function reachedHeader(ctx: OperationContext, personId: Id): Promise<HeaderRow> {
  const on = personToday(ctx);
  const [row] = await readAboutPersons<HeaderRow>(ctx, {
    capability: CAPABILITY,
    tables: [peoplePerson, peopleCivilIdentity],
    describe: { merge: true, personId },
    query: ({ reached, access }) => ctx.tx.select({
      id: peoplePerson.id,
      personCode: peoplePerson.personCode,
      mergedIntoId: peoplePerson.mergedIntoId,
      birthDate: peopleCivilIdentity.birthDate,
      ...access,
    }).from(peoplePerson)
      .leftJoin(peopleCivilIdentity, civilIdentityNow(on))
      .where(and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, personId), reached)) as unknown as Promise<HeaderRow[]>,
  });
  if (!row) {
    await findPerson(ctx, personId);
    throw outsidePopulation();
  }
  return row;
}

/** Every relationship of the Person, each inside the viewer's population, or the no-access state: a merge moves them all. */
async function reachedRelationships(ctx: OperationContext, personId: Id): Promise<MergeRelationshipView[]> {
  const rows = await readAboutRelationships<{ id: Id; [field: string]: unknown }>(ctx, {
    capability: CAPABILITY,
    tables: peopleRelationship,
    describe: { merge: true, personId },
    query: ({ where, select }) => ctx.tx.select({
      id: peopleRelationship.id,
      legalEntityId: peopleRelationship.legalEntityId,
      kind: peopleRelationship.kind,
      recordState: peopleRelationship.recordState,
      start: peopleRelationship.startDate,
      end: peopleRelationship.endDate,
      ...select,
    }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, personId), where)) as unknown as Promise<{ id: Id }[]>,
  });
  const [total] = await ctx.tx.select({ n: count() }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, personId)));
  if (rows.length !== (total?.n ?? 0)) throw outsidePopulation();
  return rows.map(row => ({
    id: row.id,
    legalEntityId: row.legalEntityId as Id,
    ...('kind' in row ? { kind: row.kind as string } : {}),
    ...('recordState' in row ? { recordState: row.recordState as string } : {}),
    ...('start' in row ? { start: row.start as LocalDate } : {}),
    ...('end' in row ? { end: (row.end ?? null) as LocalDate | null } : {}),
  }));
}

function compare(ctx: OperationContext, own: readonly MergeIdentifier[], other: readonly MergeIdentifier[]): SchemeComparison[] {
  const on = personToday(ctx);
  return own.map((identifier) => {
    const sameScheme = other.filter(item => item.scheme === identifier.scheme && item.issuingCountry === identifier.issuingCountry);
    const match = sameScheme.length === 0 ? 'only_here' : sameScheme.some(item => item.value === identifier.value) ? 'same' : 'differs';
    const labelKey = identityFor(identifier.issuingCountry, on).port.schemes.find(scheme => scheme.code === identifier.scheme)?.labelKey ?? null;
    return { scheme: identifier.scheme, labelKey, issuingCountry: identifier.issuingCountry, match } as const;
  }).sort((a, b) => `${a.scheme}:${a.issuingCountry}`.localeCompare(`${b.scheme}:${b.issuingCountry}`));
}

interface Gathered {
  readonly side: MergeSide & { readonly personId: Id };
  readonly version: number;
  readonly header: HeaderRow;
  readonly relationships: readonly MergeRelationshipView[];
}

async function gather(ctx: OperationContext, personId: Id): Promise<Gathered> {
  const header = await reachedHeader(ctx, personId);
  const relationships = await reachedRelationships(ctx, personId);
  const row = await findPerson(ctx, personId);
  const identifiers = await identifiersInForce(ctx, personId);
  return { header, relationships, version: row.version, side: { personId, mergedIntoId: row.mergedIntoId ?? null, linked: (await linkedUserOf(ctx, personId)) !== null, identifiers } };
}

async function sideView(ctx: OperationContext, own: Gathered, other: Gathered): Promise<MergeSideView> {
  const names = await displayNames(ctx, { personIds: [own.side.personId], purpose: 'everyday' });
  return {
    personId: own.side.personId,
    version: own.version,
    displayName: names.get(own.side.personId) ?? '',
    personCode: (own.header.personCode ?? null) as string | null,
    ...('birthDate' in own.header ? { birthDate: (own.header.birthDate ?? null) as LocalDate | null } : {}),
    linked: own.side.linked,
    schemes: compare(ctx, own.side.identifiers, other.side.identifiers),
    relationships: own.relationships,
  };
}

export interface MergeInput {
  readonly survivorId: Id;
  readonly absorbedId: Id;
}

/**
 * What merging `absorbedId` into `survivorId` would compare and move, and why it would be refused.
 * Both Persons must be inside the viewer's population under `huvela.people.merge`, every
 * relationship included; otherwise it is the no-access state. Not an identity lookup: it starts
 * from two Persons the viewer already reaches (a duplicate candidate and its Person).
 */
export const mergePreview = defineQuery('people.mergePreview', async (ctx, input: MergeInput): Promise<MergePreview> => {
  const survivor = await gather(ctx, input.survivorId);
  const absorbed = await gather(ctx, input.absorbedId);
  const moving = identifiersToMove(survivor.side.identifiers, absorbed.side.identifiers);
  return {
    survivor: await sideView(ctx, survivor, absorbed),
    absorbed: await sideView(ctx, absorbed, survivor),
    moves: { relationships: absorbed.relationships.length, identifiers: moving.length, modules: mergeRepoints().map(item => item.module) },
    refusals: mergeRefusals(survivor.side, absorbed.side),
  };
});

export interface MergePersonsInput extends MergeInput {
  readonly reason: string;
}

export interface MergeResult {
  readonly mergeId: Id;
  readonly survivorId: Id;
  readonly absorbedId: Id;
  /** The modules whose references were re-pointed, in the order they ran. */
  readonly repointed: readonly string[];
}

/**
 * Merges `absorbedId` into `survivorId` after review. Send the absorbed Person's version. Refused
 * (`domain_rule_violated`) with the rule `same_person`, `already_merged`, `identifier_conflict`
 * (with the schemes, never the values) or `both_linked`; a missing reason is `invalid_input`. No
 * command undoes it.
 */
export const mergePersons = defineCommand('people.mergePersons', async (ctx, input: MergePersonsInput): Promise<MergeResult> => {
  const reason = input.reason?.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  if (input.survivorId === input.absorbedId) throw refuse('domain_rule_violated', 'same_person');
  // Lock both rows in a fixed order, so two merges of the same pair never deadlock.
  const [first, second] = [input.survivorId, input.absorbedId].sort();
  const locked = new Map([[first!, await findPerson(ctx, first!, { lock: true })], [second!, await findPerson(ctx, second!, { lock: true })]]);
  const survivorRow = locked.get(input.survivorId)!;
  const absorbedRow = locked.get(input.absorbedId)!;
  ctx.expectVersion(absorbedRow.version);
  await authorizeAboutPerson(ctx, { capability: CAPABILITY, personId: input.survivorId, classes: ['personal_identity'] });
  await authorizeAboutPerson(ctx, { capability: CAPABILITY, personId: input.absorbedId, classes: ['personal_identity'] });
  const survivor = await gather(ctx, input.survivorId);
  const absorbed = await gather(ctx, input.absorbedId);
  const [refusal] = mergeRefusals(survivor.side, absorbed.side);
  if (refusal) throw refuse('domain_rule_violated', refusal.rule, null, refusal.schemes ? { schemes: refusal.schemes.join(', ') } : {});

  const repointed: string[] = [];
  for (const registration of mergeRepoints()) {
    await registration.repoint(ctx, { from: input.absorbedId, to: input.survivorId });
    repointed.push(registration.module);
  }
  await ctx.tx.update(peoplePerson).set({ mergedIntoId: input.survivorId, version: absorbedRow.version + 1 }).where(eq(peoplePerson.id, absorbedRow.id));
  await raiseVersion(ctx, survivorRow);
  const [merge] = await ctx.tx.insert(peopleMerge).values({
    organizationId: ctx.organization.id,
    survivorId: input.survivorId,
    absorbedId: input.absorbedId,
    reason,
    actor: actorOf(ctx),
    repointed,
  }).returning({ id: peopleMerge.id });
  await recordAuditEvent(ctx, {
    action: 'people.person.merged',
    subject: { kind: personMergeKind, id: merge!.id, personId: input.survivorId },
    reason,
    changes: [
      { table: peopleMerge, id: merge!.id, fields: [{ column: peopleMerge.survivorId, to: input.survivorId }, { column: peopleMerge.absorbedId, to: input.absorbedId }] },
      { table: peoplePerson, id: input.absorbedId, fields: [{ column: peoplePerson.mergedIntoId, from: null, to: input.survivorId }] },
    ],
  });
  await recordAuditEvent(ctx, {
    action: 'people.person.absorbed',
    subject: { kind: personKind, id: input.absorbedId, personId: input.absorbedId },
    reason,
  });
  await publish(ctx, personMerged, { subject: { kind: personKind, id: input.survivorId }, data: { mergeId: merge!.id, survivorId: input.survivorId, absorbedId: input.absorbedId } });
  // The survivor now holds the absorbed Person's relationships: one in use reactivates a retained record.
  const stages = await stagesOf(ctx, input.survivorId);
  for (const [legalEntityId, stage] of stages.entities) {
    if (stage.stage === 'active') await reactivateRecord(ctx, { personId: input.survivorId, legalEntityId });
  }
  return { mergeId: merge!.id, survivorId: input.survivorId, absorbedId: input.absorbedId, repointed };
});

const actorOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

/** Where a Person absorbed by a merge now lives: the survivor's id, followed through later merges; the id itself when it was never merged. */
export const mergedInto = defineQuery('people.mergedInto', async (ctx, input: { personId: Id }): Promise<{ readonly personId: Id; readonly merged: boolean }> => {
  let current = await findPerson(ctx, input.personId);
  const seen = new Set<Id>([current.id]);
  while (current.mergedIntoId && !seen.has(current.mergedIntoId)) {
    current = await findPerson(ctx, current.mergedIntoId);
    seen.add(current.id);
  }
  return { personId: current.id, merged: current.id !== input.personId };
});
