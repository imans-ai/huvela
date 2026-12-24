/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file.
 */
import { defineSubjectKind } from '../../../../kernel/ids';

export const externalPartyKind = defineSubjectKind('external_party');
export const classificationReviewKind = defineSubjectKind('classification_review');
