/**
 * Employer Pay Settings and Tax Allocations. Organization settings, not facts about a person: their
 * commands and reads check Host Permissions only (`huvela.pay.configure` to change,
 * `huvela.pay.view` to read), at the route. A relationship's own Tax Allocation is about a person
 * and goes through the access module.
 *
 * - `saveEmployerSettings`: the settings of a Legal Entity or of one of its Establishments from a
 *   day (a Timeline: each version is valid from a Pay Period's first day the employer names), the
 *   part checked against the pack's description. `employerSettings` on a date.
 * - `saveTaxAllocation`: a Tax Allocation of a Legal Entity (code, name, kind, the Establishment
 *   whose default it is, validity, the pack's part); one default per Establishment. A Tax
 *   Allocation is never a unit of the org chart (`compliance-br/esocial-e-obrigacoes.md` S-1020).
 *   `taxAllocations` lists them.
 * - `overrideTaxAllocation`: a relationship's own Tax Allocation from a day (`null` returns it to
 *   its Establishment's default), for a worker allocated to a client's works.
 * - `taxAllocationFor` (stable, no access projection): the allocation a relationship is under on
 *   a date: its override, else the default of its Establishment on that date, else none.
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { authorize, readWithAccess } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { employmentContext, getEstablishment, getLegalEntity } from '../../../kernel/structure';
import { type Instant, LocalDate } from '../../../kernel/time';
import { defineTimeline } from '../../../kernel/timeline';
import { relationshipKind } from '../../people';
import { payToday } from '../base/kinds';
import { paySubject } from '../base/schema';
import { ensureSubject, relationshipAnchors } from '../base/subjects';
import { notFoundIn, refuseIn, refuseIssues } from '../recurring/errors';
import { PAY_MANAGE, PAY_VIEW } from '../recurring/kinds';
import { type RecordDescription, checkPart } from '../tax/domain/records';
import { recordsFor } from '../tax/records-port';
import { type EmployerScope, payEmployerSettings, payTaxAllocation, payTaxAllocationOverride } from './schema';

const G = 'employer';

/** The subject of an Employer Pay Settings Timeline: a Legal Entity or an Establishment of it. */
export const employerScopeKind = defineSubjectKind('pay_employer_scope');
export const taxAllocationKind = defineSubjectKind('pay_tax_allocation');

/** Employer Pay Settings. Audit actions `pay.employer_settings.changed` and `.corrected`. */
export const employerSettingsTimeline = defineTimeline({
  name: 'pay.employer_settings',
  table: payEmployerSettings,
  subject: employerScopeKind,
  anchors: async (ctx, subjectId) => {
    const [row] = await ctx.tx.select({ legalEntityId: payEmployerSettings.legalEntityId }).from(payEmployerSettings)
      .where(and(eq(payEmployerSettings.organizationId, ctx.organization.id), eq(payEmployerSettings.subjectId, subjectId)))
      .limit(1);
    return row ? { legalEntityId: row.legalEntityId } : {};
  },
});

/** A relationship's own Tax Allocation. Audit actions `pay.tax_allocation_override.changed` and `.corrected`. */
export const taxAllocationOverrideTimeline = defineTimeline({
  name: 'pay.tax_allocation_override',
  table: payTaxAllocationOverride,
  subject: relationshipKind,
  anchors: relationshipAnchors,
});

type Part = Readonly<Record<string, string | boolean>>;

/** What the employer forms are drawn from for a Legal Entity on a date. */
export interface EmployerRecordsView {
  readonly recordsOnly: boolean;
  readonly legalEntity: RecordDescription | null;
  readonly establishment: RecordDescription | null;
  readonly taxAllocation: RecordDescription | null;
  readonly allocationKinds: readonly string[];
  readonly allocationKindPattern: string | null;
}

export const employerRecords = defineQuery('pay.employerRecords', async (ctx, input: { legalEntityId: Id; date?: LocalDate | null }): Promise<EmployerRecordsView> => {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const date = input.date ? LocalDate.parse(input.date) : payToday(ctx);
  const { port } = recordsFor(entity.country, date);
  return {
    recordsOnly: port === null,
    legalEntity: port?.employer('legal_entity', date) ?? null,
    establishment: port?.employer('establishment', date) ?? null,
    taxAllocation: port?.taxAllocation(date) ?? null,
    allocationKinds: port?.allocationKinds ?? [],
    allocationKindPattern: port?.allocationKindPattern ?? null,
  };
});

/** The scope a subject id names: the Legal Entity itself, or one of its Establishments. */
async function scopeOf(ctx: OperationContext, legalEntityId: Id, establishmentId: Id | null): Promise<{ scope: EmployerScope; subjectId: Id; country: string }> {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  if (!establishmentId) return { scope: 'legal_entity', subjectId: entity.id, country: entity.country };
  const establishment = await getEstablishment(ctx, { id: establishmentId });
  if (establishment.legalEntityId !== entity.id) throw refuseIn(G, 'invalid_input', 'establishment_other_entity', ['establishmentId']);
  return { scope: 'establishment', subjectId: establishment.id, country: entity.country };
}

export interface SaveEmployerSettingsInput {
  readonly legalEntityId: Id;
  /** The Establishment the settings are for; absent: the Legal Entity's own. */
  readonly establishmentId?: Id | null;
  /** The first day of the Pay Period the version is valid from. */
  readonly from: LocalDate;
  readonly packData: unknown;
  readonly reason?: string | null;
}

/** Records Employer Pay Settings from a day (the earlier version keeps the periods before it). */
export const saveEmployerSettings = defineCommand('pay.saveEmployerSettings', async (ctx, input: SaveEmployerSettingsInput): Promise<EmployerSettingsView> => {
  const from = LocalDate.parse(input.from);
  const { scope, subjectId, country } = await scopeOf(ctx, input.legalEntityId, input.establishmentId ?? null);
  const { port, packCode } = recordsFor(country, from);
  const checked = checkPart(port?.employer(scope, from) ?? null, input.packData);
  if (checked.issues.length > 0) throw refuseIssues(G, checked.issues);
  const reason = input.reason?.trim() || null;
  await employerSettingsTimeline.change(ctx, { subjectId, from, value: { scope, legalEntityId: input.legalEntityId, packCode, packData: checked.value }, ...(reason ? { reason } : {}) });
  return (await employerSettings(ctx, { legalEntityId: input.legalEntityId, date: from })).find(item => item.subjectId === subjectId)!;
});

export interface EmployerSettingsView {
  readonly subjectId: Id;
  readonly scope: EmployerScope;
  readonly legalEntityId: Id;
  readonly packCode: string | null;
  readonly packData: Part;
  readonly from: LocalDate;
  /** The last day, inclusive; `null` while open. */
  readonly to: LocalDate | null;
  /** Every version, newest first. */
  readonly history: readonly { readonly from: LocalDate; readonly to: LocalDate | null; readonly packData: Part }[];
}

/** The Employer Pay Settings of a Legal Entity and its Establishments in force on a date, with their versions. */
export const employerSettings = defineQuery('pay.employerSettings', async (ctx, input: { legalEntityId: Id; date?: LocalDate | null; asKnownAt?: Instant }): Promise<readonly EmployerSettingsView[]> => {
  const date = input.date ? LocalDate.parse(input.date) : payToday(ctx);
  const subjects = await ctx.tx.selectDistinct({ subjectId: payEmployerSettings.subjectId }).from(payEmployerSettings)
    .where(and(eq(payEmployerSettings.organizationId, ctx.organization.id), eq(payEmployerSettings.legalEntityId, input.legalEntityId)));
  const out: EmployerSettingsView[] = [];
  for (const { subjectId } of subjects) {
    const history = await employerSettingsTimeline.history(ctx, { subjectId, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });
    const rows = history.rows;
    const current = rows.find(row => LocalDate.compare(row.from, date) <= 0 && (row.to === null || LocalDate.compare(date, row.to) < 0));
    if (!current) continue;
    out.push({
      subjectId,
      scope: current.value.scope,
      legalEntityId: current.value.legalEntityId,
      packCode: current.value.packCode,
      packData: current.value.packData,
      from: current.from,
      to: current.to ? LocalDate.addDays(current.to, -1) : null,
      history: [...rows].reverse().map(row => ({ from: row.from, to: row.to ? LocalDate.addDays(row.to, -1) : null, packData: row.value.packData })),
    });
  }
  return out.sort((a, b) => (a.scope === b.scope ? 0 : a.scope === 'legal_entity' ? -1 : 1));
});

// ---------------------------------------------------------------------------------------------
// Tax Allocations

export interface SaveTaxAllocationInput {
  readonly id?: Id | null;
  readonly legalEntityId: Id;
  readonly code: string;
  readonly name: string;
  readonly kind?: string | null;
  readonly establishmentId?: Id | null;
  readonly isDefault?: boolean | null;
  readonly activeFrom: LocalDate;
  readonly activeUntil?: LocalDate | null;
  readonly packData?: unknown;
}

export interface TaxAllocationView {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly code: string;
  readonly name: string;
  readonly kind: string | null;
  readonly establishmentId: Id | null;
  readonly isDefault: boolean;
  readonly activeFrom: LocalDate;
  readonly activeUntil: LocalDate | null;
  readonly packData: Part;
  readonly version: number;
}

const CODE = /^[A-Za-z0-9._-]{1,30}$/;

/** Whether a kind is one the pack names, or, while its list is not shipped, one of the pattern it states. */
function kindAllowed(port: { readonly allocationKinds: readonly string[]; readonly allocationKindPattern?: string }, kind: string | null): boolean {
  if (!kind) return false;
  if (port.allocationKinds.length > 0) return port.allocationKinds.includes(kind);
  return port.allocationKindPattern === undefined || new RegExp(port.allocationKindPattern).test(kind);
}

type AllocationRow = typeof payTaxAllocation.$inferSelect;

const allocationView = (row: AllocationRow): TaxAllocationView => ({
  id: row.id,
  legalEntityId: row.legalEntityId,
  code: row.code,
  name: row.name,
  kind: row.kind,
  establishmentId: row.establishmentId,
  isDefault: row.isDefault,
  activeFrom: row.activeFrom,
  activeUntil: row.activeUntil,
  packData: row.packData,
  version: row.version,
});

/**
 * Creates or changes a Tax Allocation (send its version to change one). A default names its
 * Establishment, which has one default at a time: marking another one default takes it from the
 * earlier one. The kind must be one the pack names; the part fits its description.
 */
export const saveTaxAllocation = defineCommand('pay.saveTaxAllocation', async (ctx, input: SaveTaxAllocationInput): Promise<TaxAllocationView> => {
  const code = input.code.trim();
  const name = input.name.trim();
  if (!CODE.test(code)) throw refuseIn(G, 'invalid_input', 'allocation_code', ['code']);
  if (!name) throw refuseIn(G, 'invalid_input', 'allocation_name', ['name']);
  const activeFrom = LocalDate.parse(input.activeFrom);
  const activeUntil = input.activeUntil ? LocalDate.parse(input.activeUntil) : null;
  if (activeUntil && LocalDate.compare(activeUntil, activeFrom) <= 0) throw refuseIn(G, 'invalid_input', 'validity', ['activeUntil']);
  const { country } = await scopeOf(ctx, input.legalEntityId, input.establishmentId ?? null);
  const { port, packCode } = recordsFor(country, activeFrom);
  const kind = input.kind?.trim() || null;
  if (port && !kindAllowed(port, kind)) throw refuseIn(G, 'invalid_input', 'allocation_kind', ['kind']);
  const checked = checkPart(port?.taxAllocation(activeFrom) ?? null, input.packData ?? {});
  if (checked.issues.length > 0) throw refuseIssues(G, checked.issues);
  const isDefault = input.isDefault === true;
  if (isDefault && !input.establishmentId) throw refuseIn(G, 'invalid_input', 'default_needs_establishment', ['establishmentId']);
  const values = {
    code,
    name: name.slice(0, 120),
    kind: port ? kind : null,
    establishmentId: input.establishmentId ?? null,
    isDefault,
    activeFrom,
    activeUntil,
    packCode,
    packData: checked.value,
  };
  let row: AllocationRow;
  if (input.id) {
    const [current] = await ctx.tx.select().from(payTaxAllocation).where(and(eq(payTaxAllocation.organizationId, ctx.organization.id), eq(payTaxAllocation.id, input.id))).limit(1).for('update');
    if (!current || current.legalEntityId !== input.legalEntityId) throw notFoundIn('pay_tax_allocation');
    ctx.expectVersion(current.version);
    [row] = await ctx.tx.update(payTaxAllocation).set({ ...values, version: current.version + 1, updatedAt: ctx.clock.now() }).where(eq(payTaxAllocation.id, current.id)).returning() as [AllocationRow];
  }
  else {
    const [taken] = await ctx.tx.select({ id: payTaxAllocation.id }).from(payTaxAllocation)
      .where(and(eq(payTaxAllocation.organizationId, ctx.organization.id), eq(payTaxAllocation.legalEntityId, input.legalEntityId), eq(payTaxAllocation.code, code)))
      .limit(1);
    if (taken) throw refuseIn(G, 'domain_rule_violated', 'allocation_code_taken', ['code']);
    [row] = await ctx.tx.insert(payTaxAllocation).values({ organizationId: ctx.organization.id, legalEntityId: input.legalEntityId, ...values }).returning() as [AllocationRow];
  }
  if (isDefault) {
    const others = await ctx.tx.select().from(payTaxAllocation)
      .where(and(eq(payTaxAllocation.organizationId, ctx.organization.id), eq(payTaxAllocation.establishmentId, input.establishmentId!), eq(payTaxAllocation.isDefault, true)));
    for (const other of others.filter(item => item.id !== row.id)) {
      await ctx.tx.update(payTaxAllocation).set({ isDefault: false, version: other.version + 1, updatedAt: ctx.clock.now() }).where(eq(payTaxAllocation.id, other.id));
      await recordAuditEvent(ctx, {
        action: 'pay.tax_allocation.default_moved',
        subject: { kind: taxAllocationKind, id: other.id, legalEntityId: other.legalEntityId },
        changes: [{ table: payTaxAllocation, id: other.id, fields: [{ column: payTaxAllocation.isDefault, from: true, to: false }] }],
      });
    }
  }
  await recordAuditEvent(ctx, {
    action: input.id ? 'pay.tax_allocation.changed' : 'pay.tax_allocation.created',
    subject: { kind: taxAllocationKind, id: row.id, legalEntityId: row.legalEntityId },
    changes: [{ table: payTaxAllocation, id: row.id, fields: [payTaxAllocation.code, payTaxAllocation.name, payTaxAllocation.kind, payTaxAllocation.establishmentId, payTaxAllocation.isDefault, payTaxAllocation.activeFrom, payTaxAllocation.activeUntil, payTaxAllocation.packData] }],
  });
  return allocationView(row);
});

/** The Tax Allocations of a Legal Entity, by code. */
export const taxAllocations = defineQuery('pay.taxAllocations', async (ctx, input: { legalEntityId: Id }): Promise<readonly TaxAllocationView[]> => {
  const rows = await ctx.tx.select().from(payTaxAllocation)
    .where(and(eq(payTaxAllocation.organizationId, ctx.organization.id), eq(payTaxAllocation.legalEntityId, input.legalEntityId)))
    .orderBy(asc(payTaxAllocation.code));
  return rows.map(allocationView);
});

const activeOn = (row: AllocationRow, date: LocalDate) =>
  LocalDate.compare(row.activeFrom, date) <= 0 && (row.activeUntil === null || LocalDate.compare(date, row.activeUntil) < 0);

/**
 * Puts a relationship under its own Tax Allocation from a day, or back under its Establishment's
 * default (`allocationId: null`). The allocation must be of the relationship's Legal Entity and in
 * use on the day.
 */
export const overrideTaxAllocation = defineCommand('pay.overrideTaxAllocation', async (ctx, input: { relationshipId: Id; allocationId: Id | null; from: LocalDate; reason: string }): Promise<TaxAllocationFor> => {
  const from = LocalDate.parse(input.from);
  const subject = await ensureSubject(ctx, input.relationshipId, from);
  await authorize(ctx, { capability: PAY_MANAGE, subject: { personId: subject.personId, relationshipId: subject.relationshipId, legalEntityId: subject.legalEntityId }, classes: ['payroll_financial'] });
  const reason = input.reason?.trim();
  if (!reason) throw refuseIn(G, 'invalid_input', 'reason_required', ['reason']);
  if (input.allocationId === null) {
    const reading = await taxAllocationOverrideTimeline.at(ctx, { subjectId: subject.relationshipId, date: from });
    if (reading.state !== 'known' || reading.value.allocationId === null) throw refuseIn(G, 'domain_rule_violated', 'no_override', ['allocationId']);
    await taxAllocationOverrideTimeline.change(ctx, { subjectId: subject.relationshipId, from, value: { allocationId: null }, reason });
  }
  else {
    const [row] = await ctx.tx.select().from(payTaxAllocation).where(and(eq(payTaxAllocation.organizationId, ctx.organization.id), eq(payTaxAllocation.id, input.allocationId))).limit(1);
    if (!row || row.legalEntityId !== subject.legalEntityId) throw refuseIn(G, 'invalid_input', 'allocation_other_entity', ['allocationId']);
    if (!activeOn(row, from)) throw refuseIn(G, 'domain_rule_violated', 'allocation_inactive', ['allocationId']);
    await taxAllocationOverrideTimeline.change(ctx, { subjectId: subject.relationshipId, from, value: { allocationId: row.id }, reason });
  }
  return (await taxAllocationFor(ctx, { relationshipIds: [subject.relationshipId], date: from })).get(subject.relationshipId) ?? { relationshipId: subject.relationshipId, allocation: null, source: 'none', rowId: null };
});

export interface TaxAllocationFor {
  readonly relationshipId: Id;
  readonly allocation: TaxAllocationView | null;
  /** `override`: the relationship's own; `establishment_default`: its Establishment's default; `none`. */
  readonly source: 'override' | 'establishment_default' | 'none';
  /** The override row, for a Period Lock. */
  readonly rowId: Id | null;
}

/**
 * The Tax Allocation each relationship is under on a date (stable, no access projection): its own
 * override, else the default of the Establishment it works at on the date, else none. Nothing is
 * stored in the work setting.
 */
export const taxAllocationFor = defineQuery('pay.taxAllocationFor', async (ctx, input: { relationshipIds: readonly Id[]; date: LocalDate }): Promise<ReadonlyMap<Id, TaxAllocationFor>> => {
  const date = LocalDate.parse(input.date);
  if (input.relationshipIds.length === 0) return new Map();
  const overrides = await taxAllocationOverrideTimeline.atMany(ctx, { subjectIds: input.relationshipIds, date });
  const subjects = await ctx.tx.select().from(paySubject).where(and(eq(paySubject.organizationId, ctx.organization.id), inArray(paySubject.relationshipId, [...input.relationshipIds])));
  const entities = [...new Set(subjects.map(row => row.legalEntityId))];
  const rows = entities.length === 0
    ? []
    : await ctx.tx.select().from(payTaxAllocation).where(and(eq(payTaxAllocation.organizationId, ctx.organization.id), inArray(payTaxAllocation.legalEntityId, entities)));
  const byId = new Map(rows.map(row => [row.id, row]));
  const out = new Map<Id, TaxAllocationFor>();
  for (const relationshipId of input.relationshipIds) {
    const override = overrides.get(relationshipId);
    if (override?.state === 'known' && override.value.allocationId !== null) {
      const row = byId.get(override.value.allocationId);
      out.set(relationshipId, { relationshipId, allocation: row ? allocationView(row) : null, source: 'override', rowId: override.id });
      continue;
    }
    let establishmentId: Id | null = null;
    try {
      const context = await employmentContext(ctx, { relationshipId, date });
      establishmentId = context.establishment === 'unknown' ? null : context.establishment.id;
    }
    catch {
      establishmentId = null;
    }
    const found = establishmentId ? rows.find(row => row.establishmentId === establishmentId && row.isDefault && activeOn(row, date)) : undefined;
    out.set(relationshipId, found ? { relationshipId, allocation: allocationView(found), source: 'establishment_default', rowId: null } : { relationshipId, allocation: null, source: 'none', rowId: null });
  }
  return out;
});

/** A relationship's override history, through the access module, for the Person Record. */
export async function overridesOf(ctx: OperationContext, personId: Id): Promise<readonly { id: Id; relationshipId: Id; from: LocalDate; to: LocalDate | null; allocationId: Id | null }[]> {
  const rows = await readWithAccess<{ id: Id; relationshipId: Id; personId: Id; legalEntityId: Id; validFrom: LocalDate; validTo: LocalDate | null; allocationId?: Id | null }>(ctx, {
    capability: PAY_VIEW,
    subjectKind: taxAllocationKind,
    subject: { person: paySubject.personId, relationship: paySubject.relationshipId, legalEntity: paySubject.legalEntityId },
    tables: [payTaxAllocationOverride],
    describe: { personId },
    query: ({ where, select }) => ctx.tx.select({
      id: payTaxAllocationOverride.id,
      relationshipId: payTaxAllocationOverride.subjectId,
      personId: paySubject.personId,
      legalEntityId: paySubject.legalEntityId,
      validFrom: payTaxAllocationOverride.validFrom,
      validTo: payTaxAllocationOverride.validTo,
      allocationId: payTaxAllocationOverride.allocationId,
      ...select,
    })
      .from(payTaxAllocationOverride)
      .innerJoin(paySubject, and(eq(paySubject.organizationId, payTaxAllocationOverride.organizationId), eq(paySubject.relationshipId, payTaxAllocationOverride.subjectId)))
      .where(and(eq(payTaxAllocationOverride.organizationId, ctx.organization.id), eq(paySubject.personId, personId), isNull(payTaxAllocationOverride.supersededAt), where))
      .orderBy(asc(payTaxAllocationOverride.validFrom)) as never,
  });
  return rows.flatMap(row => row.relationshipId === undefined || row.validFrom === undefined || row.validTo === undefined
    ? []
    : [{ id: row.id, relationshipId: row.relationshipId, from: row.validFrom, to: row.validTo ? LocalDate.addDays(row.validTo, -1) : null, allocationId: row.allocationId ?? null }]);
}
