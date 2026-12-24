/**
 * What the intranet's Spaces and Publications declare (ADR 0013): the subject kinds of their
 * records, the announcement category Catalog, the Host Permissions the entry points check, the
 * reference Access Profile of communicators and the pages notifications and approvals link to.
 */
import type { PermissionCode } from '@imans/app-kit';
import { defineCatalogKind } from '../../../kernel/catalog';
import type { Context } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

export const spaceKind = defineSubjectKind('intranet_space');
export const issuerKind = defineSubjectKind('intranet_issuer');
export const publicationKind = defineSubjectKind('intranet_publication');
export const publicationAttachmentKind = defineSubjectKind('intranet_publication_attachment');

/** The announcement categories: a Catalog with starter items. */
export const categoryCatalog = defineCatalogKind({ key: 'intranet.announcement_category', labelKey: 'huvela.intranet.publications.catalogs.category' });

/**
 * The Host Permissions of this group (Manifest fragment `manifest/intranet.ts`). The App Kit takes
 * only `<app>.<resource>.<action>`, hence `huvela.intranet.spaces_manage`.
 */
export const INTRANET_VIEW: PermissionCode = 'huvela.intranet.view';
export const INTRANET_POST: PermissionCode = 'huvela.intranet.post';
export const INTRANET_ANNOUNCE: PermissionCode = 'huvela.intranet.announce';
export const INTRANET_SPACES_MANAGE: PermissionCode = 'huvela.intranet.spaces_manage';
export const INTRANET_MODERATE: PermissionCode = 'huvela.intranet.moderate';

/** The reference Access Profile of the communication team. */
export const COMMUNICATOR_PROFILE = 'intranet.communicator';

/** Who reviews an announcement when no communicator covers its Issuer. */
export const FALLBACK_REVIEWER_PROFILE = 'administrator';

/** The retention rule of official communication: the area's own clock until `privacy` has item-level rules. */
export const OFFICIAL_RETENTION = 'intranet.official_communication';

export const FEED_PAGE = '/huvela/feed';
export const publicationPage = (id: string) => `/huvela/feed/${id}`;
export const editorPage = (id: string) => `/huvela/intranet/announcements/${id}`;

/**
 * The date reads decide Audiences and pins on: the UTC date, one for the whole Organization. An
 * Audience is matched on the day, so a transfer counts from the day it takes effect.
 */
export const intranetToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
