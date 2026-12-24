/**
 * The Statutory Declaration and Quota Eligibility of a Person: recorded by holders of
 * `huvela.protected.manage` whose Grant carries `protected` for that Person, read by holders of
 * `huvela.protected.read` likewise (the "Statutory and quota" tab). A manager reads none of it; an
 * HR generalist without `protected` does not see the tab. Every read of these fields is a sensitive
 * read and writes an access-log entry (the access module does it).
 *
 * - A declaration's fields and values come from the pack serving the Legal Entity's country
 *   (`declarationFields` of `people.identity`); a declined answer is kept as declined, and becomes
 *   the official "not informed" code only through the field's `declinedCode` in the pack.
 * - A Quota Eligibility is a dated determination with a basis (never a diagnosis), the assessor,
 *   validity and a reference to evidence held in a Document of a health class; its status on a date
 *   is `expired` past its last valid day, and its expiry is watched
 *   (`people.quotaEligibilityExpiring`).
 *
 * Nothing here links a Statutory Declaration to a Voluntary Self-identification.
 */
import { and, desc, eq, isNull } from 'drizzle-orm';
import { recordAuditEvent } from '../../../../kernel/audit';
import { type UploadedFile, storeDocumentFor } from '../../../../kernel/documents';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { relationshipsOf } from '../../relationships/core/reads';
import { identityFor } from '../persons/identity';
import { findPerson } from '../persons/person-rows';
import { authorizeAboutPerson, readAboutPersons } from '../persons/reach';
import { peoplePerson } from '../persons/schema';
import { officialDeclarationValue, quotaExpiring, quotaStatusOn } from './domain/protected';
import { notFound, refuse } from './errors';
import { protectedToday, quotaEligibilityKind, statutoryDeclarationKind } from './kinds';
import { quotaAssessmentFor } from './ports';
import {
  type DeclarationAnswer, type DeclarationSource, type QuotaBasis, type QuotaKind, type QuotaSource, type QuotaStatus, DECLARATION_SOURCES, QUOTA_BASES, QUOTA_STATUSES,
  peopleQuotaEligibility, peopleStatutoryDeclaration,
} from './schema';
import { watchQuotaExpiry } from './work';

// ---------------------------------------------------------------------------------------------
// Serving pack

interface DeclarationField {
  readonly code: string;
  readonly labelKey: string;
  readonly codes: readonly { readonly code: string; readonly labelKey: string }[];
  /** The official code a declined answer becomes, when the pack maps one. */
  readonly notInformedCode: string | null;
}

interface EntityRules {
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly fields: readonly DeclarationField[];
}

async function entityRules(ctx: OperationContext, legalEntityId: Id, on: LocalDate): Promise<EntityRules> {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  const serving = identityFor(entity.country, on);
  return {
    legalEntityId,
    legalEntityName: entity.tradeName ?? entity.legalName,
    pack: serving.pack,
    recordsOnly: serving.recordsOnly,
    fields: serving.port.declarationFields.map(field => ({ code: field.code, labelKey: field.labelKey, codes: field.codes, notInformedCode: field.declinedCode ?? null })),
  };
}

/** The Legal Entities a Person has (or had) a relationship with: where their declarations and quotas belong. */
async function entitiesOf(ctx: OperationContext, personId: Id): Promise<readonly Id[]> {
  const relationships = await relationshipsOf(ctx, { personId });
  return [...new Set(relationships.filter(item => item.recordState !== 'cancelled').map(item => item.legalEntityId))];
}

async function requireEntity(ctx: OperationContext, personId: Id, legalEntityId: Id): Promise<void> {
  if (!(await entitiesOf(ctx, personId)).includes(legalEntityId)) throw refuse('invalid_input', 'no_relationship_in_entity', ['legalEntityId']);
}

// ---------------------------------------------------------------------------------------------
// Views

export interface DeclarationView {
  readonly id: Id;
  readonly field: string;
  readonly answer: DeclarationAnswer;
  readonly value: string | null;
  /** What a filing sends: the value, the pack's "not informed" code for a declined answer, or nothing. */
  readonly officialCode: string | null;
  readonly source: DeclarationSource;
  readonly declaredOn: LocalDate;
  readonly recordedAt: string;
  readonly supersededAt: string | null;
  readonly version: number;
}

export interface EntityDeclarationsView {
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly fields: readonly (Omit<DeclarationField, 'notInformedCode'> & { readonly current: DeclarationView | null; readonly history: readonly DeclarationView[] })[];
}

export interface QuotaView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly quota: QuotaKind;
  /** The stored status. */
  readonly recordedStatus: QuotaStatus;
  /** The status on the reading date (`expired` past the last valid day). */
  readonly status: QuotaStatus;
  readonly expiring: boolean;
  readonly basis: QuotaBasis | null;
  readonly source: QuotaSource | null;
  readonly assessmentId: Id | null;
  readonly verification: 'verified' | 'unverified' | null;
  readonly assessorPersonId: Id | null;
  readonly assessorName: string | null;
  readonly assessorCouncil: string | null;
  readonly assessorRegistration: string | null;
  readonly assessedOn: LocalDate;
  readonly validUntil: LocalDate | null;
  readonly evidenceDocumentId: Id | null;
  readonly supersededAt: string | null;
  readonly version: number;
}

export interface ProtectedRecordView {
  readonly personId: Id;
  readonly on: LocalDate;
  readonly declarations: readonly EntityDeclarationsView[];
  readonly quotas: readonly QuotaView[];
  readonly options: { readonly sources: readonly DeclarationSource[]; readonly statuses: readonly QuotaStatus[]; readonly bases: readonly QuotaBasis[] };
}

interface Read {
  readonly id: Id;
  readonly [field: string]: unknown;
}

/** Whether the access module removed `field` from a row (the index signature of `Read` hides the type of `accessHidden`). */
const hidden = (row: Read, field: string) => (row.accessHidden as readonly string[]).includes(field);

const instantText = (value: unknown) => (value === null || value === undefined ? null : String(value));

async function readDeclarations(ctx: OperationContext, personId: Id): Promise<Read[]> {
  return readAboutPersons<Read>(ctx, {
    capability: 'huvela.protected.read',
    tables: peopleStatutoryDeclaration,
    describe: { personId },
    query: ({ reached, access }) => ctx.tx.select({
      id: peoplePerson.id,
      declarationId: peopleStatutoryDeclaration.id,
      legalEntityId: peopleStatutoryDeclaration.legalEntityId,
      field: peopleStatutoryDeclaration.field,
      answer: peopleStatutoryDeclaration.answer,
      value: peopleStatutoryDeclaration.value,
      source: peopleStatutoryDeclaration.source,
      declaredOn: peopleStatutoryDeclaration.declaredOn,
      recordedAt: peopleStatutoryDeclaration.createdAt,
      supersededAt: peopleStatutoryDeclaration.supersededAt,
      declarationVersion: peopleStatutoryDeclaration.version,
      ...access,
    }).from(peoplePerson)
      .leftJoin(peopleStatutoryDeclaration, and(eq(peopleStatutoryDeclaration.organizationId, peoplePerson.organizationId), eq(peopleStatutoryDeclaration.personId, peoplePerson.id)))
      .where(and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, personId), reached))
      .orderBy(desc(peopleStatutoryDeclaration.createdAt)) as unknown as Promise<Read[]>,
  });
}

async function readQuotas(ctx: OperationContext, personId: Id): Promise<Read[]> {
  return readAboutPersons<Read>(ctx, {
    capability: 'huvela.protected.read',
    tables: peopleQuotaEligibility,
    describe: { personId },
    query: ({ reached, access }) => ctx.tx.select({
      id: peoplePerson.id,
      quotaId: peopleQuotaEligibility.id,
      legalEntityId: peopleQuotaEligibility.legalEntityId,
      quota: peopleQuotaEligibility.quota,
      status: peopleQuotaEligibility.status,
      basis: peopleQuotaEligibility.basis,
      source: peopleQuotaEligibility.source,
      assessmentId: peopleQuotaEligibility.assessmentId,
      assessorPersonId: peopleQuotaEligibility.assessorPersonId,
      assessorName: peopleQuotaEligibility.assessorName,
      assessorCouncil: peopleQuotaEligibility.assessorCouncil,
      assessorRegistration: peopleQuotaEligibility.assessorRegistration,
      assessedOn: peopleQuotaEligibility.assessedOn,
      validUntil: peopleQuotaEligibility.validUntil,
      evidenceDocumentId: peopleQuotaEligibility.evidenceDocumentId,
      verifiedAt: peopleQuotaEligibility.verifiedAt,
      supersededAt: peopleQuotaEligibility.supersededAt,
      quotaVersion: peopleQuotaEligibility.version,
      ...access,
    }).from(peoplePerson)
      .leftJoin(peopleQuotaEligibility, and(eq(peopleQuotaEligibility.organizationId, peoplePerson.organizationId), eq(peopleQuotaEligibility.personId, peoplePerson.id)))
      .where(and(eq(peoplePerson.organizationId, ctx.organization.id), eq(peoplePerson.id, personId), reached))
      .orderBy(desc(peopleQuotaEligibility.assessedOn), desc(peopleQuotaEligibility.createdAt)) as unknown as Promise<Read[]>,
  });
}

/** The tab is closed to a reader whose rule does not carry `protected`: the rows come back without the class's fields. */
function noProtectedClass(): HuvelaError {
  return new HuvelaError('no_access', { i18nKey: 'huvela.people.identity_protected.errors.class_not_covered', details: { rule: 'access.classes_not_covered' }, message: 'people: protected not covered' });
}

function quotaView(row: Read, on: LocalDate): QuotaView {
  const recordedStatus = row.status as QuotaStatus;
  const validUntil = (row.validUntil ?? null) as LocalDate | null;
  const source = (row.source ?? null) as QuotaSource | null;
  return {
    id: row.quotaId as Id,
    legalEntityId: row.legalEntityId as Id,
    quota: row.quota as QuotaKind,
    recordedStatus,
    status: quotaStatusOn({ status: recordedStatus, validUntil }, on),
    expiring: quotaExpiring({ status: recordedStatus, validUntil }, on),
    basis: (row.basis ?? null) as QuotaBasis | null,
    source,
    assessmentId: (row.assessmentId ?? null) as Id | null,
    verification: recordedStatus === 'eligible' ? (source === 'quota_assessment' || row.verifiedAt ? 'verified' : 'unverified') : null,
    assessorPersonId: (row.assessorPersonId ?? null) as Id | null,
    assessorName: (row.assessorName ?? null) as string | null,
    assessorCouncil: (row.assessorCouncil ?? null) as string | null,
    assessorRegistration: (row.assessorRegistration ?? null) as string | null,
    assessedOn: row.assessedOn as LocalDate,
    validUntil,
    evidenceDocumentId: (row.evidenceDocumentId ?? null) as Id | null,
    supersededAt: instantText(row.supersededAt),
    version: row.quotaVersion as number,
  };
}

/**
 * The "Statutory and quota" tab of a Person: per Legal Entity, the pack's declaration fields with
 * the current declaration and its history, and every Quota Eligibility with its status on the
 * reading date. Needs `huvela.protected.read` and a Grant carrying `protected` for the Person.
 */
export const protectedRecordOf = defineQuery('people.protectedRecord', async (ctx, input: { personId: Id; on?: LocalDate | null }): Promise<ProtectedRecordView> => {
  const on = input.on ? LocalDate.parse(input.on) : protectedToday(ctx);
  const declarations = await readDeclarations(ctx, input.personId);
  // Outside every rule (another Legal Entity, a manager, another Organization): as if it did not exist.
  if (declarations.length === 0) throw notFound('person');
  if (declarations.some(row => hidden(row, 'answer'))) throw noProtectedClass();
  const quotas = await readQuotas(ctx, input.personId);
  if (quotas.some(row => hidden(row, 'status'))) throw noProtectedClass();
  const entityIds = new Set<Id>(await entitiesOf(ctx, input.personId));
  for (const row of declarations) if (row.legalEntityId) entityIds.add(row.legalEntityId as Id);
  for (const row of quotas) if (row.legalEntityId) entityIds.add(row.legalEntityId as Id);
  const entities: EntityDeclarationsView[] = [];
  for (const legalEntityId of entityIds) {
    const rules = await entityRules(ctx, legalEntityId, on);
    const own = declarations.filter(row => row.declarationId && row.legalEntityId === legalEntityId);
    const view = (row: Read, field: DeclarationField | undefined): DeclarationView => {
      const answer = row.answer as DeclarationAnswer;
      const value = (row.value ?? null) as string | null;
      return {
        id: row.declarationId as Id,
        field: row.field as string,
        answer,
        value,
        officialCode: officialDeclarationValue({ answer, value }, field?.notInformedCode ?? null),
        source: row.source as DeclarationSource,
        declaredOn: row.declaredOn as LocalDate,
        recordedAt: String(row.recordedAt),
        supersededAt: instantText(row.supersededAt),
        version: row.declarationVersion as number,
      };
    };
    const knownCodes = new Set(rules.fields.map(field => field.code));
    const orphanFields = [...new Set(own.map(row => row.field as string))].filter(code => !knownCodes.has(code))
      .map((code): DeclarationField => ({ code, labelKey: 'huvela.people.identity_protected.declarations.retired_field', codes: [], notInformedCode: null }));
    entities.push({
      legalEntityId,
      legalEntityName: rules.legalEntityName,
      pack: rules.pack,
      recordsOnly: rules.recordsOnly,
      fields: [...rules.fields, ...orphanFields].map((field) => {
        const rows = own.filter(row => row.field === field.code).map(row => view(row, field));
        return {
          code: field.code,
          labelKey: field.labelKey,
          codes: field.codes,
          current: rows.find(row => row.supersededAt === null) ?? null,
          history: rows.filter(row => row.supersededAt !== null),
        };
      }),
    });
  }
  return {
    personId: input.personId,
    on,
    declarations: entities,
    quotas: quotas.filter(row => row.quotaId).map(row => quotaView(row, on)),
    options: { sources: DECLARATION_SOURCES, statuses: QUOTA_STATUSES, bases: QUOTA_BASES },
  };
});

// ---------------------------------------------------------------------------------------------
// Statutory Declarations

export interface RecordStatutoryDeclarationInput {
  readonly personId: Id;
  readonly legalEntityId: Id;
  /** The pack's field code. */
  readonly field: string;
  readonly answer: DeclarationAnswer;
  /** A code of the field's table, for `value`. */
  readonly value?: string | null;
  readonly source: DeclarationSource;
  readonly declaredOn: LocalDate;
}

/**
 * Inserts a Statutory Declaration whose write the caller authorized: checked against the serving
 * pack's fields and table, superseding the current one of the same field.
 */
async function writeDeclaration(ctx: CommandContext, input: RecordStatutoryDeclarationInput): Promise<Id> {
  await requireEntity(ctx, input.personId, input.legalEntityId);
  const on = protectedToday(ctx);
  const declaredOn = LocalDate.parse(input.declaredOn);
  if (LocalDate.isAfter(declaredOn, on)) throw refuse('invalid_input', 'declared_on_future', ['declaredOn']);
  if (!(DECLARATION_SOURCES as readonly string[]).includes(input.source)) throw refuse('invalid_input', 'unknown_source', ['source']);
  const rules = await entityRules(ctx, input.legalEntityId, on);
  const field = rules.fields.find(item => item.code === input.field);
  if (!field) throw refuse('invalid_input', 'unknown_field', ['field']);
  const value = input.answer === 'value' ? (input.value ?? '').trim() : null;
  if (input.answer === 'value' && !field.codes.some(item => item.code === value)) throw refuse('invalid_input', 'unknown_value', ['value']);
  const [current] = await ctx.tx.select().from(peopleStatutoryDeclaration)
    .where(and(
      eq(peopleStatutoryDeclaration.organizationId, ctx.organization.id),
      eq(peopleStatutoryDeclaration.personId, input.personId),
      eq(peopleStatutoryDeclaration.legalEntityId, input.legalEntityId),
      eq(peopleStatutoryDeclaration.field, field.code),
      isNull(peopleStatutoryDeclaration.supersededAt),
    ))
    .for('update');
  ctx.expectVersion(current?.version ?? 0);
  const id = newId();
  if (current) {
    await ctx.tx.update(peopleStatutoryDeclaration)
      .set({ supersededAt: ctx.clock.now(), supersededById: id, version: current.version + 1 })
      .where(eq(peopleStatutoryDeclaration.id, current.id));
  }
  await ctx.tx.insert(peopleStatutoryDeclaration).values({
    id,
    organizationId: ctx.organization.id,
    personId: input.personId,
    legalEntityId: input.legalEntityId,
    pack: rules.pack,
    field: field.code,
    answer: input.answer,
    value,
    source: input.source,
    declaredOn,
    version: (current?.version ?? 0) + 1,
  });
  await recordAuditEvent(ctx, {
    action: 'people.statutory_declaration.recorded',
    subject: { kind: statutoryDeclarationKind, id, personId: input.personId, legalEntityId: input.legalEntityId },
    changes: [{
      table: peopleStatutoryDeclaration,
      id,
      fields: [
        { column: peopleStatutoryDeclaration.field, to: field.code },
        peopleStatutoryDeclaration.answer,
        peopleStatutoryDeclaration.value,
        { column: peopleStatutoryDeclaration.source, to: input.source },
      ],
    }],
  });
  return id;
}

/**
 * Records a Statutory Declaration of a Person for a Legal Entity, as a holder of
 * `huvela.protected.manage`: the person's own declaration (`self`) or one HR transcribed from a
 * document (`transcribed`). Send the current declaration's version when one exists.
 */
export const recordStatutoryDeclaration = defineCommand('people.recordStatutoryDeclaration', async (ctx, input: RecordStatutoryDeclarationInput): Promise<ProtectedRecordView> => {
  await findPerson(ctx, input.personId, { lock: true });
  await authorizeAboutPerson(ctx, { capability: 'huvela.protected.manage', personId: input.personId, classes: ['protected'] });
  await writeDeclaration(ctx, input);
  return protectedRecordOf(ctx, { personId: input.personId });
});

// ---------------------------------------------------------------------------------------------
// Quota Eligibility

export interface RecordQuotaEligibilityInput {
  readonly personId: Id;
  readonly legalEntityId: Id;
  /** Default `disability`. */
  readonly quota?: QuotaKind;
  readonly status: QuotaStatus;
  readonly basis?: QuotaEligibilityBasis | null;
  /** For a pending record or transcription; an Assessment supplies its own dates. */
  readonly assessedOn?: LocalDate;
  readonly validUntil?: LocalDate | null;
}

export type QuotaEligibilityBasis
  = | { readonly kind: 'quota_assessment'; readonly assessmentId: Id }
    | {
      readonly kind: 'transcribed';
      readonly qualification: QuotaBasis | null;
      readonly assessorName: string;
      readonly council: string;
      readonly registration: string;
      readonly file: UploadedFile;
    };

function credential(value: string, field: string, maximum: number): string {
  const cleaned = value.trim();
  if (!cleaned || cleaned.length > maximum) throw refuse('invalid_input', 'assessor_credentials_required', ['basis', field]);
  return cleaned;
}

/** Inserts a Quota Eligibility whose write the caller authorized, superseding the current one. */
export async function writeQuotaEligibility(ctx: CommandContext, input: RecordQuotaEligibilityInput): Promise<Id> {
  await requireEntity(ctx, input.personId, input.legalEntityId);
  const on = protectedToday(ctx);
  const quota: QuotaKind = input.quota ?? 'disability';
  if (!QUOTA_STATUSES.includes(input.status) || input.status === 'expired') throw refuse('invalid_input', 'unknown_status', ['status']);
  const source = input.basis?.kind ?? null;
  if (input.status !== 'pending' && source === null) throw refuse('invalid_input', 'basis_required', ['basis']);
  if (input.status === 'pending' && source !== null) throw refuse('invalid_input', 'pending_has_basis', ['basis']);
  const assessmentId = input.basis?.kind === 'quota_assessment' ? input.basis.assessmentId : null;
  const transcription = input.basis?.kind === 'transcribed' ? input.basis : null;
  const assessment = assessmentId === null
    ? null
    : await quotaAssessmentFor(ctx, {
        assessmentId, personId: input.personId, legalEntityId: input.legalEntityId,
      });
  if (source === 'quota_assessment' && (!assessment || assessment.status !== input.status)) throw refuse('invalid_input', 'assessment_not_found', ['basis', 'assessmentId']);
  if (source !== null && !transcription && !assessment) throw refuse('invalid_input', 'unknown_basis', ['basis']);
  const basis = assessment?.qualification ?? transcription?.qualification ?? null;
  if (basis !== null && !QUOTA_BASES.includes(basis)) throw refuse('invalid_input', 'unknown_basis', ['basis']);
  if (input.status === 'eligible' && basis === null) throw refuse('invalid_input', 'qualification_required', ['basis', 'qualification']);
  const assessedOnInput = assessment?.assessedOn ?? input.assessedOn;
  if (!assessedOnInput) throw refuse('invalid_input', 'assessed_on_required', ['assessedOn']);
  const assessedOn = LocalDate.parse(assessedOnInput);
  if (LocalDate.isAfter(assessedOn, on)) throw refuse('invalid_input', 'assessed_on_future', ['assessedOn']);
  const validUntilInput = assessment ? assessment.validUntil : input.validUntil;
  const validUntil = validUntilInput ? LocalDate.parse(validUntilInput) : null;
  if (validUntil !== null && LocalDate.isBefore(validUntil, assessedOn)) throw refuse('invalid_input', 'validity_order', ['validUntil']);
  const assessorName = transcription ? credential(transcription.assessorName, 'assessorName', 200) : assessment?.assessorName ?? null;
  const assessorCouncil = transcription ? credential(transcription.council, 'council', 80) : null;
  const assessorRegistration = transcription ? credential(transcription.registration, 'registration', 80) : null;
  const assessorPersonId = assessment?.assessorPersonId ?? null;
  const [current] = await ctx.tx.select().from(peopleQuotaEligibility)
    .where(and(
      eq(peopleQuotaEligibility.organizationId, ctx.organization.id),
      eq(peopleQuotaEligibility.personId, input.personId),
      eq(peopleQuotaEligibility.legalEntityId, input.legalEntityId),
      eq(peopleQuotaEligibility.quota, quota),
      isNull(peopleQuotaEligibility.supersededAt),
    ))
    .for('update');
  ctx.expectVersion(current?.version ?? 0);
  // The transcription holder
  // sends evidence, but the Documents kernel does not let its uploader open the file.
  const evidenceDocumentId = transcription
    ? (await storeDocumentFor(ctx, {
        type: 'medical_certificate',
        personId: input.personId,
        legalEntityId: input.legalEntityId,
        dataClass: basis === 'rehabilitated' ? 'health_occupational' : 'health_clinical',
        file: transcription.file,
        writeOnly: true,
      })).id
    : null;
  const id = newId();
  if (current) {
    await ctx.tx.update(peopleQuotaEligibility)
      .set({ supersededAt: ctx.clock.now(), supersededById: id, version: current.version + 1 })
      .where(eq(peopleQuotaEligibility.id, current.id));
  }
  const version = (current?.version ?? 0) + 1;
  await ctx.tx.insert(peopleQuotaEligibility).values({
    id,
    organizationId: ctx.organization.id,
    personId: input.personId,
    legalEntityId: input.legalEntityId,
    quota,
    status: input.status,
    basis,
    source,
    assessmentId,
    assessorPersonId,
    assessorName,
    assessorCouncil,
    assessorRegistration,
    assessedOn,
    validUntil,
    evidenceDocumentId,
    version,
  });
  await recordAuditEvent(ctx, {
    action: 'people.quota_eligibility.recorded',
    subject: { kind: quotaEligibilityKind, id, personId: input.personId, legalEntityId: input.legalEntityId },
    changes: [{
      table: peopleQuotaEligibility,
      id,
      fields: [
        { column: peopleQuotaEligibility.quota, to: quota },
        peopleQuotaEligibility.status,
        peopleQuotaEligibility.basis,
        peopleQuotaEligibility.source,
        peopleQuotaEligibility.assessmentId,
        peopleQuotaEligibility.assessorCouncil,
        peopleQuotaEligibility.assessorRegistration,
        peopleQuotaEligibility.assessedOn,
        peopleQuotaEligibility.validUntil,
        peopleQuotaEligibility.evidenceDocumentId,
      ],
    }],
  });
  if (current) await watchQuotaExpiry(ctx, { id: current.id, status: 'pending', validUntil: null });
  await watchQuotaExpiry(ctx, { id, status: input.status, validUntil });
  return id;
}

/**
 * Records a Quota Eligibility of a Person at a Legal Entity, as a holder of
 * `huvela.protected.manage`: a new determination supersedes the current one (send its version
 * when one exists). The evidence is either a matching concluded Assessment from occupational
 * health or a write-only transcription. A pending record has neither.
 */
export const recordQuotaEligibility = defineCommand('people.recordQuotaEligibility', async (ctx, input: RecordQuotaEligibilityInput): Promise<ProtectedRecordView> => {
  await findPerson(ctx, input.personId, { lock: true });
  await authorizeAboutPerson(ctx, { capability: 'huvela.protected.manage', personId: input.personId, classes: ['protected'] });
  await writeQuotaEligibility(ctx, input);
  return protectedRecordOf(ctx, { personId: input.personId });
});
