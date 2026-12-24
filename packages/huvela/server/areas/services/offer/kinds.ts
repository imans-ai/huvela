/**
 * What the `offer` group declares (ADR 0013): the subject kind of HR's overlay, the Host
 * Permissions its entry points check, the capability `huvela.services.for_me`, the pages it links
 * to and the date its reads decide on.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { Context } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

export const linkedServiceKind = defineSubjectKind('services_linked_service');
export const deskServiceKind = defineSubjectKind('services_desk_service');

/**
 * The capability of the catalogue (`services.for_me`):
 * open to workers and to former workers, who see only the Services their owners opened for the
 * `former` stage. Declared by the `services` Manifest fragment.
 */
export const SERVICES_FOR_ME: PermissionCode = 'huvela.services.for_me';
/** Desks, Services, routing, bulletins: here, HR's overlay on Linked Services. */
export const SERVICES_CONFIGURE: PermissionCode = 'huvela.services.configure';

export const CATALOG_PAGE = '/huvela/me/services';
export const MY_REQUESTS_PAGE = '/huvela/me/requests';

/** The i18n prefix of this group's copy (`i18n/locales/<locale>/services-offer.json`). */
export const OFFER_KEY = 'huvela.services.offer';

/** The date the catalogue decides Audiences and reporting lines on: the UTC date, as the intranet's. */
export const servicesToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
