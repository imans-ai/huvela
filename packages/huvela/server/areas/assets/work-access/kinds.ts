/**
 * What the work-access group declares: the subject kinds of its records, the Catalog of resource
 * kinds, the Host Permissions its entry point checks and the pages its notices link to.
 */
import type { PermissionCode } from '@imans/app-kit';
import { defineCatalogKind } from '../../../kernel/catalog';
import { defineSubjectKind } from '../../../kernel/ids';

export const workResourceKind = defineSubjectKind('assets_work_resource');
export const workAccessKind = defineSubjectKind('assets_work_access');
export const accessReviewKind = defineSubjectKind('assets_access_review');

export const resourceKindCatalog = defineCatalogKind({ key: 'assets.work_resource_kind', labelKey: 'huvela.assets.work_access.catalogs.resource_kind' });

export const WORK_ACCESS_VIEW: PermissionCode = 'huvela.work_access.view';
export const WORK_ACCESS_FULFIL: PermissionCode = 'huvela.work_access.fulfil';
export const WORK_ACCESS_CONFIGURE: PermissionCode = 'huvela.work_access.configure';
export const WORK_ACCESS_REVIEW: PermissionCode = 'huvela.work_access.review';
export const ASSETS_REQUEST: PermissionCode = 'huvela.assets.request';
export const SELF_USE: PermissionCode = 'huvela.self.use';

export const WORK_ACCESS_PAGE = '/huvela/assets/work-access';
export const MY_EQUIPMENT_PAGE = '/huvela/me/equipment';
