/**
 * What the equipment group declares (ADR 0013): the subject kinds of its records, its Catalogs
 * (Asset Types and the document types of its Documents), the "today" it decides overdue on, and
 * the Host Permissions its entry point checks.
 */
import type { PermissionCode } from '@imans/app-kit';
import { defineCatalogKind } from '../../../kernel/catalog';
import type { Context } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

export const assetKind = defineSubjectKind('assets_asset');
export const assetTypeKind = defineSubjectKind('assets_type');
export const kitKind = defineSubjectKind('assets_kit');
export const provisionKind = defineSubjectKind('assets_provision');
export const deliveryKind = defineSubjectKind('assets_delivery');
export const custodyKind = defineSubjectKind('assets_custody');
export const returnKind = defineSubjectKind('assets_return');
export const returnDueKind = defineSubjectKind('assets_return_due');
export const requestKind = defineSubjectKind('assets_request');
export const occurrenceKind = defineSubjectKind('assets_occurrence');
export const chargeReferralKind = defineSubjectKind('assets_charge_referral');
export const assetsSettingsKind = defineSubjectKind('assets_settings');

/** The kinds of equipment an Organization tracks; an Asset Type carries the rules of one item. */
export const assetTypeCatalog = defineCatalogKind({ key: 'assets.asset_type', labelKey: 'huvela.assets.equipment.catalogs.asset_type' });

/** The starter Asset Types of every Organization: four tracked one by one, two by quantity. */
export const STARTER_ASSET_TYPES = ['notebook', 'monitor', 'mobile_phone', 'badge', 'uniform', 'headset'] as const;

/** The document types of this group's Documents, starter items of the `documents` kernel's Catalog. */
export const DOCUMENT_TYPES = {
  term: 'assets_responsibility_term',
  receipt: 'assets_return_receipt',
  evidence: 'assets_evidence',
} as const;

/** The retention rule of the group's records and Documents (a code of the pack's `privacy.retention-minima`). */
export const CUSTODY_RETENTION = 'assets.custody';

export const ASSETS_VIEW: PermissionCode = 'huvela.assets.view';
export const ASSETS_MANAGE: PermissionCode = 'huvela.assets.manage';
export const ASSETS_CONFIGURE: PermissionCode = 'huvela.assets.configure';
export const ASSETS_REQUEST: PermissionCode = 'huvela.assets.request';
export const ASSETS_CHARGE_REFER: PermissionCode = 'huvela.assets.charge_refer';
export const SELF_USE: PermissionCode = 'huvela.self.use';

/** Pages the group's notifications and approvals link to. */
export const QUEUE_PAGE = '/huvela/assets';
export const MY_EQUIPMENT_PAGE = '/huvela/me/equipment';
export const INVENTORY_PAGE = '/huvela/assets/inventory';

/** The date overdue and grace are decided on: the UTC date, one for the whole Organization. */
export const assetsToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
