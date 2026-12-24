/**
 * The subject kinds of the `leaves` group's records (ADR 0013), registered from its composition
 * file, the capabilities it reads and writes under, and the pages its links open.
 */
import type { PermissionCode } from '@imans/app-kit';
import { defineSubjectKind } from '../../../kernel/ids';

export const certificateKind = defineSubjectKind('time_off_certificate');
export const clinicalRecordKind = defineSubjectKind('time_off_clinical_record');
export const benefitCaseKind = defineSubjectKind('time_off_benefit_case');
export const returnCaseKind = defineSubjectKind('time_off_return_case');
export const parentalLeaveKind = defineSubjectKind('time_off_parental_leave');
export const protectionFactKind = defineSubjectKind('time_off_protection_fact');

/** HR reads leave cases (`time`, and the case facts with `health_occupational`). */
export const VIEW: PermissionCode = 'huvela.time_off.view';
/** HR records and changes leave cases, through a Grant. */
export const MANAGE: PermissionCode = 'huvela.time_off.manage';
/** Opens a certificate file and edits the clinical record, only with a Grant carrying `health_clinical`. */
export const CERTIFICATES: PermissionCode = 'huvela.time_off.certificates_review';
/**
 * The person's own side: tell of an absence, send a certificate, read their own leave facts. The
 * area's own self-and-manager code, read and written under the self rule only.
 */
export const SELF: PermissionCode = 'huvela.time_off.request';
/**
 * The occupational health team's read capability, declared by that area's Manifest fragment:
 * `protectionFacts` reads under it, so that the physician reads the leave-derived Protection Facts
 * without time off's own capabilities.
 */
export const OCCUPATIONAL_HEALTH_VIEW: PermissionCode = 'huvela.occupational_health.view';

/** The specialist page of leave cases. */
export const LEAVES_PAGE = '/huvela/time-off/leaves';
/** The certificate review queue, the only route that opens certificate files. */
export const CERTIFICATES_PAGE = '/huvela/time-off/certificates';
/** The person's own time-off page. */
export const MY_TIME_OFF_PAGE = '/huvela/me/time-off';
/** The phone page where a person tells of a sickness and sends a certificate. */
export const MY_CERTIFICATE_PAGE = '/huvela/me/time-off/certificate';
/** One absence, where its leave panel shows. */
export const absencePage = (absenceId: string): string => `/huvela/time-off/absences/${absenceId}`;
