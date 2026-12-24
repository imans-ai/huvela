/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file, and
 * the pages its links open.
 */
import { defineSubjectKind } from '../../../../kernel/ids';

export const changeRequestKind = defineSubjectKind('people_change_request');
export const addressSlotKind = defineSubjectKind('person_address');
export const emergencyContactKind = defineSubjectKind('people_emergency_contact');
export const immigrationKind = defineSubjectKind('people_immigration');
export const profileKind = defineSubjectKind('people_profile');
export const profilePhotoKind = defineSubjectKind('people_profile_photo');
export const PROFILE_PHOTO_TYPE = 'profile_photo';

/** The person's own record, where they see their data, change it and follow their requests. */
export const MY_RECORD_PAGE = '/huvela/me/record';
/** HR's queue of Personal Data Change Requests. */
export const CHANGE_REQUESTS_PAGE = '/huvela/people/change-requests';
