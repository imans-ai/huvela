/**
 * The Catalog of justification reasons: each item has a stable code that the statement, the exports
 * and the Brazilian AEJ carry as the reason of an inclusion or a disregard. The Organization
 * relabels, adds or deactivates items; starter items come from the group's defaults. Medical
 * reasons are not offered: hours covered by a medical certificate are time off's.
 */
import { defineCatalogKind } from '../../../kernel/catalog';

export const justificationReason = defineCatalogKind({
  key: 'worktime.justification_reason',
  labelKey: 'huvela.worktime.treatment.catalogs.justification_reason',
});

export const STARTER_REASONS = [
  'forgot_to_punch',
  'device_unavailable',
  'system_outage',
  'business_travel',
  'external_work',
  'training',
  'mandatory_meeting',
  'transport_delay',
  'personal_matter',
  'manager_request',
  'duplicate_mark',
  'wrong_relationship',
  'other',
] as const;
