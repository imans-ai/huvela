/**
 * The subject kinds of the notifications module's records (ADR 0013), registered from its
 * composition file.
 */
import { defineSubjectKind } from '../ids';

export const notificationKind = defineSubjectKind('notification');
export const notificationSettingKind = defineSubjectKind('notification_setting');
export const notificationPreferenceKind = defineSubjectKind('notification_preference');
export const contactPolicyKind = defineSubjectKind('notification_contact_policy');
export const establishmentWindowKind = defineSubjectKind('notification_establishment_window');
