/**
 * Reference defaults of operation group `equipment` of the `assets` area, inserted once into every
 * Organization and left alone once it holds them: the starter items of the `assets.asset_type`
 * Catalog and an Asset Type for each (notebook, monitor, mobile phone and badge tracked one by one
 * with a term; uniform and headset by quantity), and the document types of the group's Documents
 * (Term of Responsibility, return receipt, evidence). Keys start with the group's name. Joined by
 * the area's `defaults.ts`.
 *
 * Reference Access Profiles: the `assets.asset_custodian`
 * profile, scoped by its Grants (an Establishment's Legal Entity, units), seeing the journey card
 * only and storing terms and receipts; and the equipment capabilities added to the HR generalist
 * (the fallback Custodian when nobody holds the Custodian profile in scope) and to the
 * administrator. The access Custodian ships with work access.
 */
import { and, eq } from 'drizzle-orm';
import { catalogStarterItems } from '../../../kernel/catalog';
import { documentType } from '../../../kernel/documents';
import { defineReferenceProfile, extendReferenceProfile } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext } from '../../../kernel/http';
import { type DefaultItem, defineDefaults } from '../../../kernel/seeding';
import type { Tracking } from './domain/model';
import {
  ASSETS_CHARGE_REFER, ASSETS_CONFIGURE, ASSETS_MANAGE, ASSETS_VIEW, DOCUMENT_TYPES, STARTER_ASSET_TYPES, assetTypeCatalog, assetTypeKind,
} from './kinds';
import { ASSET_CUSTODIAN_PROFILE } from './notices';
import { assetsType } from './schema';

const TRACKING: Readonly<Record<(typeof STARTER_ASSET_TYPES)[number], Tracking>> = {
  notebook: 'individual',
  monitor: 'individual',
  mobile_phone: 'individual',
  badge: 'individual',
  uniform: 'quantity',
  headset: 'quantity',
};

/** The names the starter types get, in Brazilian Portuguese (the default data locale); the Organization renames them. */
const STARTER_NAMES: Readonly<Record<(typeof STARTER_ASSET_TYPES)[number], string>> = {
  notebook: 'Notebook',
  monitor: 'Monitor',
  mobile_phone: 'Celular',
  badge: 'Crachá',
  uniform: 'Uniforme',
  headset: 'Headset',
};

/** A starter Asset Type over its Catalog item; its name is the item's code until the Organization renames it. */
const starterTypes: DefaultItem[] = STARTER_ASSET_TYPES.map(code => ({
  key: `equipment.asset_type.${code}`,
  version: 1,
  async insert(ctx) {
    const [taken] = await ctx.tx.select({ id: assetsType.id }).from(assetsType)
      .where(and(eq(assetsType.organizationId, ctx.organization.id), eq(assetsType.code, code)));
    if (taken) return;
    const [row] = await ctx.tx.insert(assetsType).values({
      organizationId: ctx.organization.id,
      code,
      name: STARTER_NAMES[code],
      tracking: TRACKING[code],
      termRequired: TRACKING[code] === 'individual',
      inspectionOnReturn: TRACKING[code] === 'individual',
    }).returning();
    await recordAuditEvent(ctx, { action: 'assets.asset_type.created', subject: { kind: assetTypeKind, id: row!.id } });
  },
}));

/**
 * Inserts the starter Asset Types an Organization lacks; the demo seed calls it, so the story holds
 * them even where the reference defaults were not registered.
 */
export async function ensureStarterTypes(ctx: CommandContext): Promise<void> {
  for (const item of starterTypes) await item.insert(ctx, { previousVersion: null });
}

/** The Custodian profile, and the fallback Custodian's and the administrator's additions. */
const profiles: DefaultItem[] = [
  defineReferenceProfile({
    key: ASSET_CUSTODIAN_PROFILE,
    labelKey: 'huvela.assets.equipment.profiles.asset_custodian',
    version: 2,
    capabilities: [ASSETS_VIEW, ASSETS_MANAGE, 'huvela.documents.manage', 'huvela.issuance.perform'],
    dataClasses: ['directory', 'employment'],
  }),
  extendReferenceProfile({ profile: 'hr_generalist', version: 1, capabilities: [ASSETS_VIEW, ASSETS_MANAGE] }),
  extendReferenceProfile({ profile: 'administrator', version: 1, capabilities: [ASSETS_VIEW, ASSETS_MANAGE, ASSETS_CONFIGURE, ASSETS_CHARGE_REFER] }),
];

export const defaults = defineDefaults([
  ...catalogStarterItems(assetTypeCatalog, STARTER_ASSET_TYPES.map(code => ({ code, labelKey: `huvela.assets.equipment.asset_types.${code}` }))),
  ...catalogStarterItems(documentType, Object.values(DOCUMENT_TYPES).map(code => ({ code, labelKey: `huvela.assets.equipment.document_types.${code}` }))),
  ...starterTypes,
  ...profiles,
].map(item => ({ ...item, key: item.key.startsWith('equipment.') ? item.key : `equipment.${item.key}` })));
