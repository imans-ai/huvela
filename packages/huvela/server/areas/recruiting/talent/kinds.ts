/**
 * What the talent group declares: the subject kind of a Talent Profile (the CV Documents are
 * attached to it), the Catalog of skill tags, the CV's document type and the processing activity
 * that holds the profile.
 */
import { defineCatalogKind } from '../../../kernel/catalog';
import { defineSubjectKind } from '../../../kernel/ids';

export const talentProfileKind = defineSubjectKind('recruiting_talent_profile');

/** Skills as tags: Organization Items only, with a few starters. */
export const tagCatalog = defineCatalogKind({ key: 'recruiting.tag', labelKey: 'huvela.recruiting.talent.catalogs.tag' });

/** The starter tags every Organization gets; their names come from the locale files. */
export const STARTER_TAGS = ['forklift', 'quality_control', 'spreadsheets', 'customer_service', 'english', 'spanish', 'leadership', 'maintenance'] as const;

/** The CV's document type, a starter item of the `documents` kernel's Catalog. */
export const CV_DOCUMENT_TYPE = 'recruiting_cv';

/** The talent pool's activity holds the profile and its CV; its basis is the candidate's consent. */
export const POOL_ACTIVITY = 'recruiting.pool';
export const PROSPECT_ACTIVITY = 'recruiting.prospecting';
export const SUPPRESSION_ACTIVITY = 'recruiting.suppression';
export const POOL_PURPOSE = 'recruiting.talent_pool';
export const TALENT_SEARCH = 'huvela.recruiting.talent_search';
export const POOL_REACH = 'recruiting.pool_membership';
export const poolMembershipKind = defineSubjectKind('recruiting_pool_membership');
export const prospectKind = defineSubjectKind('recruiting_prospect');
export const contactSuppressionKind = defineSubjectKind('recruiting_contact_suppression');
