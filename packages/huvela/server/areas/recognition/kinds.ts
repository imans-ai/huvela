/**
 * What the `recognition` area declares (ADR 0013): the subject kinds of its records, the Host
 * Permissions its entry points check (Manifest fragment `manifest/recognition.ts`), the date its
 * reads and limits use and the pages notifications and the Inbox link to.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { Context } from '../../kernel/http';
import { defineSubjectKind } from '../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../kernel/time';

export const recognitionKind = defineSubjectKind('recognition');
export const recognitionReportKind = defineSubjectKind('recognition_report');
export const recognitionPreferenceKind = defineSubjectKind('recognition_preference');
export const recognitionSettingsKind = defineSubjectKind('recognition_settings');

export const RECOGNITION_USE: PermissionCode = 'huvela.recognition.use';
export const RECOGNITION_MODERATE: PermissionCode = 'huvela.recognition.moderate';
export const RECOGNITION_CONFIGURE: PermissionCode = 'huvela.recognition.configure';

export const WALL_PAGE = '/huvela/recognition';
export const MINE_PAGE = '/huvela/recognition/mine';
export const MODERATION_PAGE = '/huvela/recognition/moderation';

/**
 * The date Celebrations, the scope and the monthly limits are read on: the UTC date, one for the
 * whole Organization, as Recognitions belong to the Organization and not to a Legal Entity.
 */
export const recognitionToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
