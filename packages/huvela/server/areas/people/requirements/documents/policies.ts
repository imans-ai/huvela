/**
 * Document type policies: one per type of the `documents` kernel's Catalog, Organization-wide.
 *
 * - `documentPolicies(ctx, { legalEntityId? })`: every type the Organization may use with its
 *   policy in force (the Organization's saved one, else the pack's default for the Legal Entity's
 *   country, else Huvela's fallback), whether the pack forbids it or wants a justification, and the
 *   version to send when saving (`0` while at the default).
 * - `saveDocumentPolicy`: saves the Organization's policy of one type (send that version).
 * - Inside the area: `policiesFor(ctx, country, date)`, the policy of every type for a pack.
 *
 * Settings, not a person: the route checks `huvela.people.configure` and no access rule applies.
 */
import { and, eq } from 'drizzle-orm';
import { type DataClass, isDataClass } from '../../../../db/schema/columns';
import { recordAuditEvent } from '../../../../kernel/audit';
import { catalogItems } from '../../../../kernel/catalog';
import { ACCEPTANCE_LEVELS, documentType } from '../../../../kernel/documents';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { getLegalEntity } from '../../../../kernel/structure';
import type { LocalDate } from '../../../../kernel/time';
import { defaultCountry } from '../../identity/persons/identity';
import { DOCUMENT_SUBJECTS, type DocumentPolicy, type DocumentSubjectKind, READERS, type Reader, UPLOADERS, type Uploader } from './domain/rules';
import { refuse } from './errors';
import { CONFIGURE, documentTypePolicyKind, requirementsToday } from './kinds';
import type { PeopleRequirementsPort } from './ports';
import { peopleDocumentTypePolicy } from './schema';
import { requirementsPortFor } from './serving';

type PolicyRow = typeof peopleDocumentTypePolicy.$inferSelect;

/** What a type gets when neither the Organization nor the pack says anything: about the Person, HR uploads and reads. */
export const FALLBACK_POLICY: Omit<DocumentPolicy, 'type'> = {
  subject: 'person',
  dataClass: 'personal_identity',
  retentionRule: 'labour.records',
  tracksExpiry: false,
  expiryLeadDays: null,
  acceptanceLevel: null,
  uploadedBy: ['self', 'hr'],
  readBy: ['self', 'hr'],
  evidences: null,
};

/** What the pack says about a type beyond its policy. */
export type TypeRestriction = 'forbidden' | 'needs_justification' | null;

export interface PolicyView extends DocumentPolicy {
  /** The copy key of the type's name (the pack's or the Catalog's), when there is one. */
  readonly labelKey: string | null;
  /** Where the policy in force comes from. */
  readonly source: 'organization' | 'pack' | 'fallback';
  readonly restriction: TypeRestriction;
  /** The Organization's row, when it saved one. */
  readonly id: Id | null;
  /** The version to send when saving: `0` while at the default. */
  readonly version: number;
}

export interface PoliciesView {
  /** The pack whose defaults and restrictions are shown. */
  readonly pack: string;
  readonly recordsOnly: boolean;
  readonly country: string | null;
  readonly policies: readonly PolicyView[];
}

const policyOfRow = (row: PolicyRow): DocumentPolicy => ({
  type: row.typeCode,
  subject: row.subject,
  dataClass: row.dataClass,
  retentionRule: row.retentionRule,
  tracksExpiry: row.tracksExpiry,
  expiryLeadDays: row.expiryLeadDays,
  acceptanceLevel: row.acceptanceLevel,
  uploadedBy: row.uploadedBy,
  readBy: row.readBy,
  evidences: row.evidences,
});

async function policyRows(ctx: OperationContext): Promise<Map<string, PolicyRow>> {
  const rows = await ctx.tx.select().from(peopleDocumentTypePolicy).where(eq(peopleDocumentTypePolicy.organizationId, ctx.organization.id));
  return new Map(rows.map(row => [row.typeCode, row]));
}

/** What the pack says about a type: forbidden, needs a justification, or nothing. */
export function restrictionOf(port: PeopleRequirementsPort, type: string): TypeRestriction {
  if (port.forbiddenTypes.some(item => item.type === type)) return 'forbidden';
  if (port.justificationTypes.some(item => item.type === type)) return 'needs_justification';
  return null;
}

/** The policy in force of a type: the Organization's, else the pack's default, else the fallback. */
function resolvePolicy(type: string, row: PolicyRow | undefined, port: PeopleRequirementsPort): Omit<PolicyView, 'restriction'> {
  if (row) {
    const fromPack = port.documentTypes.find(item => item.type === type);
    return { ...policyOfRow(row), labelKey: fromPack?.labelKey ?? null, source: 'organization', id: row.id, version: row.version };
  }
  const fromPack = port.documentTypes.find(item => item.type === type);
  if (fromPack) {
    const { labelKey, ...policy } = fromPack;
    return { ...policy, labelKey, source: 'pack', id: null, version: 0 };
  }
  return { ...FALLBACK_POLICY, type, labelKey: null, source: 'fallback', id: null, version: 0 };
}

/** The policy of every type a pack or the Organization knows, by type code, for a country on a date. */
export async function policiesFor(ctx: OperationContext, country: string, on: LocalDate): Promise<Map<string, PolicyView>> {
  const { port } = requirementsPortFor(country, on);
  const rows = await policyRows(ctx);
  const types = new Set([...port.documentTypes.map(item => item.type), ...rows.keys()]);
  return new Map([...types].map(type => [type, { ...resolvePolicy(type, rows.get(type), port), restriction: restrictionOf(port, type) }]));
}

/** The policy in force of one type, for a country on a date. */
export async function policyOf(ctx: OperationContext, type: string, country: string, on: LocalDate): Promise<PolicyView> {
  const { port } = requirementsPortFor(country, on);
  const rows = await policyRows(ctx);
  return { ...resolvePolicy(type, rows.get(type), port), restriction: restrictionOf(port, type) };
}

async function countryOf(ctx: OperationContext, legalEntityId: Id | null | undefined): Promise<string | null> {
  if (legalEntityId) return (await getLegalEntity(ctx, { id: legalEntityId })).country;
  return defaultCountry(ctx);
}

/**
 * Every document type the Organization may use (the Catalog's items, the pack's types and the
 * types it saved a policy for) with the policy in force, for a Legal Entity's pack (default: the
 * country of most of the Organization's Legal Entities).
 */
export const documentPolicies = defineQuery('people.documentPolicies', async (ctx, input: { legalEntityId?: Id | null }): Promise<PoliciesView> => {
  const today = requirementsToday(ctx);
  const country = await countryOf(ctx, input.legalEntityId);
  const serving = requirementsPortFor(country ?? 'ZZ', today);
  const rows = await policyRows(ctx);
  const catalog = await catalogItems(ctx, { kind: documentType.key, on: today, ...(input.legalEntityId ? { legalEntityId: input.legalEntityId } : {}) });
  const labels = new Map(catalog.items.map(item => [item.code, item.labelKey]));
  const types = new Set([...catalog.items.map(item => item.code), ...serving.port.documentTypes.map(item => item.type), ...rows.keys()]);
  const policies = [...types].sort().map((type): PolicyView => {
    const resolved = resolvePolicy(type, rows.get(type), serving.port);
    return { ...resolved, labelKey: resolved.labelKey ?? labels.get(type) ?? null, restriction: restrictionOf(serving.port, type) };
  });
  return { pack: serving.pack, recordsOnly: serving.recordsOnly, country, policies };
});

export interface SaveDocumentPolicyInput {
  readonly type: string;
  readonly subject: DocumentSubjectKind;
  readonly dataClass: DataClass;
  readonly retentionRule: string;
  readonly tracksExpiry: boolean;
  readonly expiryLeadDays?: number | null;
  readonly acceptanceLevel?: string | null;
  readonly uploadedBy: readonly Uploader[];
  readonly readBy: readonly Reader[];
  readonly evidences?: string | null;
}

const RETENTION = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$/;
const GROUP = /^[a-z][a-z0-9_]{0,39}$/;

/** Checks and shapes a policy; throws the refusal naming the field. */
function checkedPolicy(input: SaveDocumentPolicyInput): DocumentPolicy {
  const type = input.type?.trim();
  if (!type) throw refuse('invalid_input', 'type_required', ['type']);
  if (!(DOCUMENT_SUBJECTS as readonly string[]).includes(input.subject)) throw refuse('invalid_input', 'policy_subject', ['subject']);
  if (!isDataClass(input.dataClass)) throw refuse('invalid_input', 'policy_data_class', ['dataClass']);
  const retentionRule = input.retentionRule?.trim() ?? '';
  if (!RETENTION.test(retentionRule)) throw refuse('invalid_input', 'policy_retention', ['retentionRule']);
  const lead = input.expiryLeadDays ?? null;
  if (lead !== null && (!Number.isInteger(lead) || lead < 0 || lead > 365)) throw refuse('invalid_input', 'policy_lead_days', ['expiryLeadDays']);
  const level = input.acceptanceLevel?.trim() || null;
  if (level !== null && !(ACCEPTANCE_LEVELS as readonly string[]).includes(level)) throw refuse('invalid_input', 'policy_acceptance_level', ['acceptanceLevel']);
  const uploadedBy = [...new Set(input.uploadedBy ?? [])];
  if (uploadedBy.length === 0 || uploadedBy.some(item => !(UPLOADERS as readonly string[]).includes(item))) throw refuse('invalid_input', 'policy_uploaded_by', ['uploadedBy']);
  const readBy = [...new Set(input.readBy ?? [])];
  if (readBy.some(item => !(READERS as readonly string[]).includes(item))) throw refuse('invalid_input', 'policy_read_by', ['readBy']);
  const evidences = input.evidences?.trim() || null;
  if (evidences !== null && !GROUP.test(evidences)) throw refuse('invalid_input', 'policy_evidences', ['evidences']);
  return { type, subject: input.subject, dataClass: input.dataClass, retentionRule, tracksExpiry: input.tracksExpiry === true, expiryLeadDays: lead, acceptanceLevel: level, uploadedBy, readBy, evidences };
}

/**
 * Saves the Organization's policy of a document type (send the version `documentPolicies` gave,
 * `0` for a type still at its default). The type must be an item of the document-type Catalog.
 */
export const saveDocumentPolicy = defineCommand('people.saveDocumentPolicy', async (ctx, input: SaveDocumentPolicyInput): Promise<PolicyView> => {
  if (!ctx.can(CONFIGURE)) throw new HuvelaError('no_permission', { params: { permission: CONFIGURE } });
  return storePolicy(ctx, input);
});

/** Checks and writes a policy inside a command that checked the Permission (the command above, the demo); records the audit event. */
export async function storePolicy(ctx: CommandContext, input: SaveDocumentPolicyInput): Promise<PolicyView> {
  const policy = checkedPolicy(input);
  const catalog = await catalogItems(ctx, { kind: documentType.key, on: requirementsToday(ctx) });
  if (!catalog.items.some(item => item.code === policy.type)) throw refuse('invalid_input', 'unknown_type', ['type']);
  const [current] = await ctx.tx.select().from(peopleDocumentTypePolicy)
    .where(and(eq(peopleDocumentTypePolicy.organizationId, ctx.organization.id), eq(peopleDocumentTypePolicy.typeCode, policy.type)))
    .for('update');
  ctx.expectVersion(current?.version ?? 0);
  const values = {
    subject: policy.subject,
    dataClass: policy.dataClass,
    retentionRule: policy.retentionRule,
    tracksExpiry: policy.tracksExpiry,
    expiryLeadDays: policy.expiryLeadDays,
    acceptanceLevel: policy.acceptanceLevel,
    uploadedBy: policy.uploadedBy,
    readBy: policy.readBy,
    evidences: policy.evidences,
  };
  const [row] = current
    ? await ctx.tx.update(peopleDocumentTypePolicy).set({ ...values, version: current.version + 1 }).where(eq(peopleDocumentTypePolicy.id, current.id)).returning()
    : await ctx.tx.insert(peopleDocumentTypePolicy).values({ id: newId(), organizationId: ctx.organization.id, typeCode: policy.type, ...values }).returning();
  await recordAuditEvent(ctx, {
    action: current ? 'people.document_policy.changed' : 'people.document_policy.created',
    subject: { kind: documentTypePolicyKind, id: row!.id },
    changes: [{
      table: peopleDocumentTypePolicy,
      id: row!.id,
      fields: [
        peopleDocumentTypePolicy.subject,
        { column: peopleDocumentTypePolicy.dataClass, from: current?.dataClass ?? null, to: policy.dataClass },
        peopleDocumentTypePolicy.retentionRule,
        peopleDocumentTypePolicy.tracksExpiry,
        peopleDocumentTypePolicy.expiryLeadDays,
        peopleDocumentTypePolicy.acceptanceLevel,
        peopleDocumentTypePolicy.uploadedBy,
        peopleDocumentTypePolicy.readBy,
        peopleDocumentTypePolicy.evidences,
      ],
    }],
  });
  const country = await defaultCountry(ctx);
  const { port } = requirementsPortFor(country ?? 'ZZ', requirementsToday(ctx));
  return { ...resolvePolicy(policy.type, row!, port), restriction: restrictionOf(port, policy.type) };
}
