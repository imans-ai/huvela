/**
 * Tax Profiles and Pay Declarations: standing facts of a relationship and per-period declarations
 * are different records, so last month's declaration never silently becomes this month's
 * instruction.
 *
 * - `saveTaxProfile`: the relationship's Tax Profile from a day (a Timeline: a change from a later
 *   period keeps the earlier one for the periods it covered), its part checked against the pack's
 *   description.
 * - `saveDeclaration`: a declaration of one kind for one Pay Period (its first day), with the
 *   Document that proves it; saving the same kind and period again replaces it (send its version).
 * - Stable reads (no access projection): `taxProfile` on a date and `declarations` of a period,
 *   for payroll. Screens: `taxOf` (the Person Record) and `myTax` ("My pay").
 * - `taxRecords`: what the forms are drawn from (the pack's descriptions for a Legal Entity).
 */
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { authorize, linkedPersonOf, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { getLegalEntity } from '../../../kernel/structure';
import { type Instant, LocalDate } from '../../../kernel/time';
import { defineTimeline } from '../../../kernel/timeline';
import { relationshipKind } from '../../people';
import { payToday } from '../base/kinds';
import { paySubject } from '../base/schema';
import { ensureSubject, relationshipAnchors } from '../base/subjects';
import { refuseIn, refuseIssues } from '../recurring/errors';
import { declarationRecorded } from '../recurring/events';
import { PAY_MANAGE, PAY_VIEW, PAY_VIEW_OWN } from '../recurring/kinds';
import { type RecordDescription, checkPart } from './domain/records';
import { declarationKind, taxProfileKind } from './kinds';
import { recordsFor } from './records-port';
import { payDeclaration, payTaxProfile } from './schema';

const G = 'tax';

const actorOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

/** The Timeline of a relationship's Tax Profile. Audit actions `pay.tax_profile.changed` and `.corrected`. */
export const taxProfileTimeline = defineTimeline({
  name: 'pay.tax_profile',
  table: payTaxProfile,
  subject: relationshipKind,
  anchors: relationshipAnchors,
});

type Part = Readonly<Record<string, string | boolean>>;

/** The descriptions a Legal Entity's forms are drawn from on a date: `recordsOnly` when its country's pack types none. */
export interface TaxRecordsView {
  readonly recordsOnly: boolean;
  readonly taxProfile: RecordDescription | null;
  readonly declarations: readonly RecordDescription[];
}

export const taxRecords = defineQuery('pay.taxRecords', async (ctx, input: { legalEntityId: Id; date?: LocalDate | null }): Promise<TaxRecordsView> => {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const date = input.date ? LocalDate.parse(input.date) : payToday(ctx);
  const { port } = recordsFor(entity.country, date);
  return { recordsOnly: port === null, taxProfile: port?.taxProfile(date) ?? null, declarations: port?.declarations(date) ?? [] };
});

/** Records a relationship's Tax Profile from a day; the part must fit the pack's description. */
export const saveTaxProfile = defineCommand('pay.saveTaxProfile', async (ctx, input: { relationshipId: Id; from: LocalDate; packData: unknown; reason?: string | null }): Promise<TaxView> => {
  const from = LocalDate.parse(input.from);
  const subject = await ensureSubject(ctx, input.relationshipId, from);
  await authorize(ctx, { capability: PAY_MANAGE, subject: { personId: subject.personId, relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId }, classes: ['payroll_financial'] });
  const entity = await getLegalEntity(ctx, { id: subject.legalEntityId });
  const { port, packCode } = recordsFor(entity.country, from);
  const checked = checkPart(port?.taxProfile(from) ?? null, input.packData);
  if (checked.issues.length > 0) throw refuseIssues(G, checked.issues);
  const reason = input.reason?.trim() || null;
  await taxProfileTimeline.change(ctx, { subjectId: subject.relationshipId, from, value: { packCode, packData: checked.value }, ...(reason ? { reason } : {}) });
  return taxViewOf(ctx, subject.personId, PAY_VIEW, false);
});

export interface SaveDeclarationInput {
  readonly relationshipId: Id;
  readonly kind: string;
  /** The first day of the Pay Period it is for. */
  readonly periodStart: LocalDate;
  readonly packData: unknown;
  readonly declaredOn: LocalDate;
  readonly evidenceDocumentId?: Id | null;
}

/**
 * Records a Pay Declaration of one kind for one Pay Period. A kind the pack does not describe is
 * refused; so is a declaration dated after today. Saving the same kind and period again replaces
 * it: send its version.
 */
export const saveDeclaration = defineCommand('pay.saveDeclaration', async (ctx, input: SaveDeclarationInput): Promise<TaxView> => {
  const periodStart = LocalDate.parse(input.periodStart);
  const declaredOn = LocalDate.parse(input.declaredOn);
  if (LocalDate.compare(declaredOn, payToday(ctx)) > 0) throw refuseIn(G, 'invalid_input', 'declared_in_future', ['declaredOn']);
  const subject = await ensureSubject(ctx, input.relationshipId, periodStart);
  await authorize(ctx, { capability: PAY_MANAGE, subject: { personId: subject.personId, relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId }, classes: ['payroll_financial'] });
  const entity = await getLegalEntity(ctx, { id: subject.legalEntityId });
  const { port, packCode } = recordsFor(entity.country, periodStart);
  const description = port?.declarations(periodStart).find(item => item.code === input.kind) ?? null;
  if (!description) throw refuseIn(G, 'invalid_input', 'declaration_kind', ['kind']);
  const checked = checkPart(description, input.packData);
  if (checked.issues.length > 0) throw refuseIssues(G, checked.issues);
  const [existing] = await ctx.tx.select().from(payDeclaration)
    .where(and(eq(payDeclaration.organizationId, ctx.organization.id), eq(payDeclaration.relationshipId, subject.relationshipId), eq(payDeclaration.kind, input.kind), eq(payDeclaration.periodStart, periodStart)))
    .limit(1)
    .for('update');
  if (existing) ctx.expectVersion(existing.version);
  const values = { packCode, packData: checked.value, declaredOn, evidenceDocumentId: input.evidenceDocumentId ?? null, recordedBy: actorOf(ctx) };
  const [row] = existing
    ? await ctx.tx.update(payDeclaration).set({ ...values, version: existing.version + 1, updatedAt: ctx.clock.now() }).where(eq(payDeclaration.id, existing.id)).returning()
    : await ctx.tx.insert(payDeclaration).values({
        organizationId: ctx.organization.id,
        relationshipId: subject.relationshipId,
        personId: subject.personId,
        legalEntityId: subject.legalEntityId,
        kind: input.kind,
        periodStart,
        ...values,
      }).returning();
  await recordAuditEvent(ctx, {
    action: existing ? 'pay.declaration.replaced' : 'pay.declaration.recorded',
    subject: { kind: declarationKind, id: row!.id, personId: subject.personId, legalEntityId: subject.legalEntityId, employmentRelationshipId: subject.relationshipId },
    changes: [{ table: payDeclaration, id: row!.id, fields: [payDeclaration.kind, payDeclaration.periodStart, payDeclaration.packData, payDeclaration.declaredOn, payDeclaration.evidenceDocumentId] }],
  });
  await publish(ctx, declarationRecorded, {
    subject: { kind: relationshipKind, id: subject.relationshipId },
    data: { declarationId: row!.id, relationshipId: subject.relationshipId, periodStart },
  });
  return taxViewOf(ctx, subject.personId, PAY_VIEW, false);
});

// ---------------------------------------------------------------------------------------------
// Stable reads

export interface TaxProfileReading {
  readonly relationshipId: Id;
  readonly packCode: string | null;
  readonly packData: Part;
  readonly from: LocalDate;
  readonly rowId: Id;
}

/** The Tax Profiles of relationships on a date (stable, no access projection). No entry: none recorded. */
export const taxProfile = defineQuery('pay.taxProfile', async (ctx, input: { relationshipIds: readonly Id[]; date: LocalDate; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, TaxProfileReading>> => {
  if (input.relationshipIds.length === 0) return new Map();
  const readings = await taxProfileTimeline.atMany(ctx, { subjectIds: input.relationshipIds, date: LocalDate.parse(input.date), ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });
  const out = new Map<Id, TaxProfileReading>();
  for (const [id, reading] of readings) {
    if (reading.state !== 'known') continue;
    out.set(id, { relationshipId: id, packCode: reading.value.packCode, packData: reading.value.packData, from: reading.from, rowId: reading.id });
  }
  return out;
});

export interface DeclarationReading {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly kind: string;
  readonly periodStart: LocalDate;
  readonly packCode: string | null;
  readonly packData: Part;
  readonly declaredOn: LocalDate;
  readonly evidenceDocumentId: Id | null;
}

/** The declarations of relationships for one Pay Period (stable, no access projection). */
export const declarations = defineQuery('pay.declarations', async (ctx, input: { relationshipIds: readonly Id[]; periodStart: LocalDate }): Promise<ReadonlyMap<Id, readonly DeclarationReading[]>> => {
  if (input.relationshipIds.length === 0) return new Map();
  const rows = await ctx.tx.select().from(payDeclaration)
    .where(and(eq(payDeclaration.organizationId, ctx.organization.id), inArray(payDeclaration.relationshipId, [...input.relationshipIds]), eq(payDeclaration.periodStart, LocalDate.parse(input.periodStart))));
  const out = new Map<Id, DeclarationReading[]>();
  for (const row of rows) {
    out.set(row.relationshipId, [...(out.get(row.relationshipId) ?? []), {
      id: row.id,
      relationshipId: row.relationshipId,
      kind: row.kind,
      periodStart: row.periodStart,
      packCode: row.packCode,
      packData: row.packData,
      declaredOn: row.declaredOn,
      evidenceDocumentId: row.evidenceDocumentId,
    }]);
  }
  return out;
});

// ---------------------------------------------------------------------------------------------
// Screens

export interface TaxProfileEntry {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly from: LocalDate;
  /** The last day, inclusive; `null` while open. */
  readonly to: LocalDate | null;
  readonly packData: Part | null;
}

export interface DeclarationEntry {
  readonly id: Id;
  readonly relationshipId: Id;
  readonly kind: string;
  readonly periodStart: LocalDate;
  readonly packData: Part | null;
  readonly declaredOn: LocalDate | null;
  readonly evidenceDocumentId: Id | null;
  readonly version: number;
}

export interface TaxView {
  readonly profiles: readonly TaxProfileEntry[];
  readonly declarations: readonly DeclarationEntry[];
  readonly hidden: readonly string[];
}

async function taxViewOf(ctx: OperationContext, personId: Id, capability: PermissionCode, selfOnly: boolean): Promise<TaxView> {
  const profiles = await readWithAccess<{ id: Id; relationshipId: Id; personId: Id; legalEntityId: Id; validFrom: LocalDate; validTo: LocalDate | null; packData?: Part }>(ctx, {
    capability,
    subjectKind: taxProfileKind,
    subject: { person: paySubject.personId, relationship: payTaxProfile.subjectId, legalEntity: paySubject.legalEntityId },
    selfOnly,
    tables: [payTaxProfile],
    describe: { personId },
    query: ({ where, select }) => ctx.tx.select({
      id: payTaxProfile.id,
      relationshipId: payTaxProfile.subjectId,
      personId: paySubject.personId,
      legalEntityId: paySubject.legalEntityId,
      validFrom: payTaxProfile.validFrom,
      validTo: payTaxProfile.validTo,
      packData: payTaxProfile.packData,
      ...select,
    })
      .from(payTaxProfile)
      .innerJoin(paySubject, and(eq(paySubject.organizationId, payTaxProfile.organizationId), eq(paySubject.relationshipId, payTaxProfile.subjectId)))
      .where(and(eq(payTaxProfile.organizationId, ctx.organization.id), eq(paySubject.personId, personId), isNull(payTaxProfile.supersededAt), where))
      .orderBy(desc(payTaxProfile.validFrom)) as never,
  });
  const declared = await readWithAccess<typeof payDeclaration.$inferSelect>(ctx, {
    capability,
    subjectKind: declarationKind,
    subject: { person: payDeclaration.personId, relationship: payDeclaration.relationshipId, legalEntity: payDeclaration.legalEntityId },
    selfOnly,
    tables: [payDeclaration],
    describe: { personId },
    query: ({ where, select }) => ctx.tx.select({
      id: payDeclaration.id,
      relationshipId: payDeclaration.relationshipId,
      personId: payDeclaration.personId,
      legalEntityId: payDeclaration.legalEntityId,
      kind: payDeclaration.kind,
      periodStart: payDeclaration.periodStart,
      packData: payDeclaration.packData,
      declaredOn: payDeclaration.declaredOn,
      evidenceDocumentId: payDeclaration.evidenceDocumentId,
      version: payDeclaration.version,
      ...select,
    })
      .from(payDeclaration)
      .where(and(eq(payDeclaration.organizationId, ctx.organization.id), eq(payDeclaration.personId, personId), where))
      .orderBy(desc(payDeclaration.periodStart))
      .limit(48) as never,
  });
  const hidden = new Set<string>([...profiles.flatMap(row => row.accessHidden), ...declared.flatMap(row => row.accessHidden)]);
  return {
    profiles: profiles.flatMap(row => row.relationshipId === undefined || row.validFrom === undefined || row.validTo === undefined
      ? []
      : [{ id: row.id, relationshipId: row.relationshipId, from: row.validFrom, to: row.validTo ? LocalDate.addDays(row.validTo, -1) : null, packData: row.packData ?? null }]),
    declarations: declared.flatMap((row) => {
      const { relationshipId, kind, periodStart, version } = row;
      if (relationshipId === undefined || kind === undefined || periodStart === undefined || version === undefined) return [];
      return [{
        id: row.id,
        relationshipId,
        kind,
        periodStart,
        packData: row.packData ?? null,
        declaredOn: row.declaredOn ?? null,
        evidenceDocumentId: row.evidenceDocumentId ?? null,
        version,
      }];
    }),
    hidden: [...hidden],
  };
}

/** The tax part of the Person Record's Pay tab. */
export async function taxOf(ctx: OperationContext, personId: Id): Promise<TaxView> {
  return taxViewOf(ctx, personId, PAY_VIEW, false);
}

/** The tax part of "My pay", under the self rule. */
export async function myTax(ctx: OperationContext): Promise<TaxView | null> {
  const personId = await linkedPersonOf(ctx);
  if (!personId) return null;
  return taxViewOf(ctx, personId, PAY_VIEW_OWN, true);
}
