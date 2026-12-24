/**
 * Obligation Definitions: the pack's, read from its dated Statutory Dataset through the
 * `obligations.definitions` port, and the Organization's own, entered on the settings page.
 * `definitionsFor` is the one read the register uses: every definition that applies to a Legal
 * Entity on a date, whichever its source, with the dataset pin.
 *
 * Organization settings, not about a person: reading needs `huvela.obligations.view` and changing
 * `huvela.obligations.configure`; the commands record audit events about the definition. A statutory
 * duty is never waivable; an Organization-defined one always is.
 */
import { and, asc, eq } from 'drizzle-orm';
import { AGENDA_FAMILIES } from '../../../kernel/agenda';
import { recordAuditEvent } from '../../../kernel/audit';
import { type DatasetPin, capability, portFor } from '../../../kernel/country';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import type { CompletionEvidence } from '../register/domain/obligation';
import { notFound } from '../register/errors';
import { OBLIGATIONS_CONFIGURE, OBLIGATIONS_VIEW, obligationDefinitionKind, obligationsToday, requirePermission } from '../register/kinds';
import {
  type Anchor, type Definition, ORGANIZATION_FAMILY, type OrganizationTrigger, anchorsFor, appliesOn, counterpartyLabelKey, fromPack, organizationTrigger, ruleProblem,
} from './domain/definitions';
import { refuse } from './errors';
import { type DeadlineRuleData, type ObligationDefinitionsPort, obligationDefinitionsPort } from './ports';
import { obligationsDefinition } from './schema';

type DefinitionRow = typeof obligationsDefinition.$inferSelect;

/** The pack's port serving a Legal Entity on a date, or `null` when its country is served records only. */
export function definitionsPortOf(entity: { readonly country: string }, date: LocalDate): ObligationDefinitionsPort | null {
  if (capability(entity, obligationDefinitionsPort, date).level === 'unsupported') return null;
  return portFor(entity, obligationDefinitionsPort, date);
}

/** The definitions of a Legal Entity on a date, as the register uses them. */
export interface DefinitionsOn {
  readonly definitions: readonly Definition[];
  /** The pack's dataset version read, or `null` (records only, or nothing found). */
  readonly pin: DatasetPin | null;
  /** The date is beyond the pack's coverage: the last covered version was read instead. */
  readonly stale: boolean;
  /** The country has no pack definitions: only the Organization's apply. */
  readonly recordsOnly: boolean;
}

const fromRow = (row: DefinitionRow): Definition => ({
  code: row.code,
  source: 'organization',
  labelKey: null,
  name: row.name,
  family: row.family,
  kind: 'duty',
  eventType: null,
  filingFamily: null,
  counterparty: row.counterparty,
  trigger: organizationTrigger(row.trigger, row.recurrenceMonth),
  appliesTo: [],
  variant: null,
  anchor: row.anchor,
  rule: row.rule,
  leadDays: row.leadDays,
  completion: row.completion,
  deliverer: 'employer',
  waivable: row.waivable,
  legalReference: row.legalReference,
  researchReference: null,
  unconfirmed: null,
});

async function organizationRows(ctx: OperationContext): Promise<DefinitionRow[]> {
  return ctx.tx.select().from(obligationsDefinition)
    .where(eq(obligationsDefinition.organizationId, ctx.organization.id))
    .orderBy(asc(obligationsDefinition.code));
}

/**
 * Every definition that applies to a Legal Entity on a date: the pack's, then the Organization's.
 * Beyond the pack's coverage the last covered version is read and the result says `stale`: the
 * duty is still recorded, flagged.
 */
export async function definitionsFor(ctx: OperationContext, legalEntityId: Id, date: LocalDate): Promise<DefinitionsOn> {
  const entity = await getLegalEntity(ctx, { id: legalEntityId });
  const organization = (await organizationRows(ctx))
    .filter(row => appliesOn(row, legalEntityId, date))
    .map(fromRow);
  const port = definitionsPortOf(entity, date);
  if (!port) return { definitions: organization, pin: null, stale: false, recordsOnly: true };
  let result = port.definitions(date);
  let stale = false;
  if (result.status === 'stale_dataset') {
    stale = true;
    result = port.definitions(result.coverageUntil);
  }
  if (result.status !== 'found') return { definitions: organization, pin: null, stale, recordsOnly: false };
  const { labelPrefix } = result.content;
  return {
    definitions: [...result.content.definitions.map(item => fromPack(item, labelPrefix)), ...organization],
    pin: result.pin,
    stale,
    recordsOnly: false,
  };
}

// ---------------------------------------------------------------------------------------------
// Reads for the settings page

/** A definition as the settings page lists it. */
export interface DefinitionView {
  /** The Organization definition's id; `null` for the pack's. */
  readonly id: Id | null;
  readonly code: string;
  readonly source: 'pack' | 'organization';
  readonly labelKey: string | null;
  readonly name: string | null;
  readonly family: string;
  readonly kind: 'duty' | 'filing';
  readonly eventType: string | null;
  readonly filingFamily: string | null;
  readonly counterparty: string;
  /** The copy key of a pack definition's counterparty; `null` for the Organization's, whose `counterparty` is its own text. */
  readonly counterpartyKey: string | null;
  readonly trigger: Definition['trigger'];
  readonly anchor: Anchor;
  readonly rule: DeadlineRuleData;
  readonly leadDays: number;
  readonly completion: CompletionEvidence;
  readonly deliverer: Definition['deliverer'];
  readonly waivable: boolean;
  readonly legalReference: string | null;
  readonly researchReference: string | null;
  readonly unconfirmed: string | null;
  /** The Legal Entities an Organization definition applies to; empty for every one. */
  readonly legalEntityIds: readonly string[];
  readonly activeFrom: LocalDate | null;
  readonly activeUntil: LocalDate | null;
  readonly version: number;
}

export interface DefinitionsView {
  readonly definitions: readonly DefinitionView[];
  readonly pin: DatasetPin | null;
  readonly stale: boolean;
  readonly recordsOnly: boolean;
}

const viewOf = (definition: Definition, row: DefinitionRow | null): DefinitionView => ({
  id: row?.id ?? null,
  code: definition.code,
  source: definition.source,
  labelKey: definition.labelKey,
  name: definition.name,
  family: definition.family,
  kind: definition.kind,
  eventType: definition.eventType,
  filingFamily: definition.filingFamily,
  counterparty: definition.counterparty,
  counterpartyKey: definition.source === 'pack' ? counterpartyLabelKey(definition.code, definition.counterparty) : null,
  trigger: definition.trigger,
  anchor: definition.anchor,
  rule: definition.rule,
  leadDays: definition.leadDays,
  completion: definition.completion,
  deliverer: definition.deliverer,
  waivable: definition.waivable,
  legalReference: definition.legalReference,
  researchReference: definition.researchReference,
  unconfirmed: definition.unconfirmed,
  legalEntityIds: row?.legalEntityIds ?? [],
  activeFrom: row?.activeFrom ?? null,
  activeUntil: row?.activeUntil ?? null,
  version: row?.version ?? 0,
});

/**
 * The definitions of a Legal Entity on a date (today by default): the pack's, marked as such and
 * never editable, and the Organization's that apply there. Without a Legal Entity, every one of
 * the Organization's, active or not.
 */
export const listDefinitions = defineQuery('obligations.definitions', async (ctx, input: { legalEntityId?: Id | null; on?: LocalDate | null }): Promise<DefinitionsView> => {
  requirePermission(ctx, OBLIGATIONS_VIEW);
  const rows = await organizationRows(ctx);
  if (!input.legalEntityId) {
    return { definitions: rows.map(row => viewOf(fromRow(row), row)), pin: null, stale: false, recordsOnly: true };
  }
  const byCode = new Map(rows.map(row => [row.code, row]));
  const on = await definitionsFor(ctx, input.legalEntityId, input.on ? LocalDate.parse(input.on) : obligationsToday(ctx));
  return {
    definitions: on.definitions.map(definition => viewOf(definition, byCode.get(definition.code) ?? null)),
    pin: on.pin,
    stale: on.stale,
    recordsOnly: on.recordsOnly,
  };
});

// ---------------------------------------------------------------------------------------------
// Organization definitions

export interface SaveDefinitionInput {
  readonly id?: Id | null;
  /** `snake_case`; stored as `org.<code>`. Fixed once created. */
  readonly code: string;
  readonly name: string;
  /** An Agenda Family; `organization` when none is given. */
  readonly family?: string | null;
  readonly counterparty: string;
  readonly legalEntityIds?: readonly Id[] | null;
  readonly trigger: OrganizationTrigger;
  readonly recurrenceMonth?: number | null;
  readonly anchor: Anchor;
  readonly rule: DeadlineRuleData;
  readonly leadDays?: number | null;
  readonly completion: CompletionEvidence;
  readonly legalReference?: string | null;
  readonly activeFrom: LocalDate;
  readonly activeUntil?: LocalDate | null;
}

const CODE = /^[a-z][a-z0-9_]{1,59}$/;

function check(input: SaveDefinitionInput): void {
  if (!input.id && !CODE.test(input.code.replace(/^org\./, ''))) throw refuse('invalid_input', 'code', ['code']);
  if (input.name.trim().length === 0 || input.name.trim().length > 120) throw refuse('invalid_input', 'name', ['name']);
  if (input.counterparty.trim().length === 0 || input.counterparty.trim().length > 120) throw refuse('invalid_input', 'counterparty', ['counterparty']);
  if (input.family && !(AGENDA_FAMILIES as readonly string[]).includes(input.family)) throw refuse('invalid_input', 'family', ['family']);
  if (input.trigger === 'yearly' && (!input.recurrenceMonth || input.recurrenceMonth < 1 || input.recurrenceMonth > 12)) throw refuse('invalid_input', 'recurrence_month', ['recurrenceMonth']);
  if (!anchorsFor(input.trigger).includes(input.anchor)) throw refuse('invalid_input', 'anchor', ['anchor']);
  const problem = ruleProblem(input.rule);
  if (problem) throw refuse('invalid_input', problem, ['rule']);
  const lead = input.leadDays ?? 5;
  if (!Number.isInteger(lead) || lead < 0 || lead > 90) throw refuse('invalid_input', 'lead_days', ['leadDays']);
  if (input.activeUntil && LocalDate.compare(input.activeUntil, input.activeFrom) <= 0) throw refuse('invalid_input', 'active_until', ['activeUntil']);
}

/**
 * Creates an Organization-defined obligation or changes one (with the version last read). It
 * applies from the next occurrence on; obligations already opened keep the rule they opened with.
 * Always waivable.
 */
export const saveDefinition = defineCommand('obligations.saveDefinition', async (ctx, input: SaveDefinitionInput): Promise<DefinitionView> => {
  requirePermission(ctx, OBLIGATIONS_CONFIGURE);
  return storeDefinition(ctx, input);
});

/** The write of `saveDefinition` after its Permission check, with its rules and audit event (the demo seeds through it). */
export async function storeDefinition(ctx: CommandContext, input: SaveDefinitionInput): Promise<DefinitionView> {
  check(input);
  for (const legalEntityId of input.legalEntityIds ?? []) await getLegalEntity(ctx, { id: legalEntityId });
  const values = {
    name: input.name.trim(),
    family: input.family || ORGANIZATION_FAMILY,
    counterparty: input.counterparty.trim(),
    legalEntityIds: [...new Set(input.legalEntityIds ?? [])],
    trigger: input.trigger,
    recurrenceMonth: input.trigger === 'yearly' ? input.recurrenceMonth ?? null : null,
    anchor: input.anchor,
    rule: input.rule,
    leadDays: input.leadDays ?? 5,
    completion: input.completion,
    waivable: true,
    legalReference: input.legalReference?.trim() || null,
    activeFrom: LocalDate.parse(input.activeFrom),
    activeUntil: input.activeUntil ? LocalDate.parse(input.activeUntil) : null,
  };
  let row: DefinitionRow;
  if (input.id) {
    const [current] = await ctx.tx.select().from(obligationsDefinition)
      .where(and(eq(obligationsDefinition.organizationId, ctx.organization.id), eq(obligationsDefinition.id, input.id)))
      .for('update');
    if (!current) throw notFound('obligation_definition');
    ctx.expectVersion(current.version);
    const [updated] = await ctx.tx.update(obligationsDefinition)
      .set({ ...values, version: current.version + 1, updatedAt: ctx.clock.now() })
      .where(and(eq(obligationsDefinition.organizationId, ctx.organization.id), eq(obligationsDefinition.id, current.id)))
      .returning();
    row = updated!;
  }
  else {
    const code = `org.${input.code.replace(/^org\./, '')}`;
    const [taken] = await ctx.tx.select({ id: obligationsDefinition.id }).from(obligationsDefinition)
      .where(and(eq(obligationsDefinition.organizationId, ctx.organization.id), eq(obligationsDefinition.code, code)))
      .limit(1);
    if (taken) throw refuse('domain_rule_violated', 'code_taken', ['code']);
    const [created] = await ctx.tx.insert(obligationsDefinition).values({ organizationId: ctx.organization.id, code, ...values }).returning();
    row = created!;
  }
  await recordAuditEvent(ctx, {
    action: input.id ? 'obligations.definition.changed' : 'obligations.definition.created',
    subject: { kind: obligationDefinitionKind, id: row.id },
    changes: [{
      table: obligationsDefinition,
      id: row.id,
      fields: [
        obligationsDefinition.code,
        obligationsDefinition.name,
        obligationsDefinition.family,
        obligationsDefinition.trigger,
        obligationsDefinition.rule,
        obligationsDefinition.completion,
        obligationsDefinition.activeFrom,
        obligationsDefinition.activeUntil,
      ],
    }],
  });
  return viewOf(fromRow(row), row);
}
