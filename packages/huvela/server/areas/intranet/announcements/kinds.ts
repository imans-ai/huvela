/**
 * What the Read Confirmation declares (ADR 0013): the subject kinds of its records, the Host
 * Permissions its entry points check and the pages its notifications and Inbox items link to. The
 * App Kit takes only `<app>.<resource>.<action>`, so the log's `huvela.intranet.readership.view` is
 * `huvela.intranet.readership_view`.
 */
import type { PermissionCode } from '@imans/app-kit';
import { defineSubjectKind } from '../../../kernel/ids';

export const readConfirmationRequestKind = defineSubjectKind('intranet_read_confirmation_request');
export const attestationSessionKind = defineSubjectKind('intranet_attestation_session');
export const attestationKind = defineSubjectKind('intranet_attestation');
export const followUpSettingKind = defineSubjectKind('intranet_follow_up_setting');

export const INTRANET_ATTEST: PermissionCode = 'huvela.intranet.attest';
export const INTRANET_READERSHIP_VIEW: PermissionCode = 'huvela.intranet.readership_view';
export const INTRANET_CONFIGURE: PermissionCode = 'huvela.intranet.configure';
export const INTRANET_ALERT: PermissionCode = 'huvela.intranet.alert';
/** The line manager's door to the Follow-up List of current direct reports (the `access` kernel's). */
export const TEAM_USE: PermissionCode = 'huvela.team.use';
export const SELF_USE: PermissionCode = 'huvela.self.use';

/** The access-log rules of the Follow-up List: who read it under which fixed projection. */
export const FOLLOW_UP_RULES = {
  publisher: 'intranet.follow_up_publisher',
  author: 'intranet.follow_up_author',
  manager: 'intranet.follow_up_manager',
} as const;

/** The Inbox source of Read Confirmation Requests. */
export const READ_CONFIRMATIONS_SOURCE = 'intranet.read_confirmations';

/** The retention rule of reading and confirmation records: the area's own clock. */
export const READING_RETENTION = 'intranet.reading_confirmation';

/** How long a first open is kept after the announcement expires. */
export const OPEN_RETENTION_DAYS = 90;

export const MY_CONFIRMATIONS_PAGE = '/huvela/me/confirmations';
export const teamFollowUpPage = (id: string) => `/huvela/team/confirmations/${id}`;
export const readershipPage = (id: string) => `/huvela/intranet/readership/${id}`;
/** The announcement's page from a surface that carried the notice: no interstitial. */
export const noticedPage = (id: string) => `/huvela/feed/${id}?notice=1`;
