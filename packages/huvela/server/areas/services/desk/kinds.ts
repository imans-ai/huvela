/**
 * What the `desk` group declares (ADR 0013): the subject kind of a Desk, the Host Permissions its
 * entry points check and the i18n prefix of its copy.
 */
import type { PermissionCode } from '@imans/app-kit';
import { defineSubjectKind } from '../../../kernel/ids';

export const deskKind = defineSubjectKind('services_desk');

/**
 * May be a Desk Agent: necessary, never sufficient. The Desk
 * (its Access Profiles and member list) and a Grant covering the data subject for the Service's
 * Data Class still decide (ADR 0091).
 */
export const SERVICES_HANDLE: PermissionCode = 'huvela.services.handle';

/** The i18n prefix of this group's copy (`i18n/locales/<locale>/services-desk.json`). */
export const DESK_KEY = 'huvela.services.desk';
