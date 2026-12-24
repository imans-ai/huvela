/**
 * Operation group `talent` of the `recruiting` area, server side (the Talent Profile, the CV, the
 * talent pool, prospects, Contact Suppression and search), re-exported by the area's entry point.
 *
 * Commands: `saveProfile`, `setTags`, `uploadCv` (`huvela.recruiting.manage` over a Candidacy of the
 * Person). Query: `talentProfile` (in the viewer's widest role over the Person's Candidacies).
 *
 * Declared: the subject kind of a Talent Profile (its CV Documents are attached to it, read through
 * the candidacies group's subject authorizer), the Catalog `recruiting.tag` with starter tags, the
 * document type `recruiting_cv` and the processing activity `recruiting.pool`.
 */
export { LANGUAGE_LEVELS, PROFILE_LIMITS, WORK_ARRANGEMENTS, profileProblem } from './domain/profile';
export type { LanguageLevel, ProfileContent, ProfileEducation, ProfileExperience, ProfileLanguage, ProfileLink, ProfilePreferences, WorkArrangementPreference } from './domain/profile';
export { poolTalentProfile, saveProfile, setTags, talentProfile, uploadCv, writeCv, writeProfile } from './profile';
export type { CvView, ProfileInput, TalentProfileView } from './profile';
export { CV_DOCUMENT_TYPE, POOL_ACTIVITY, STARTER_TAGS, tagCatalog, talentProfileKind } from './kinds';
export { inviteToPool, recordPoolConsent, withdrawFromPool, poolReachSource, poolCandidateHolders, onPoolConsentEnded, onPoolDeadline, poolDeadline } from './pool';
export { addProspect, recordProspectNotice, suppressContact, onProspectDeadline, prospectDeadline } from './prospects';
export { searchTalent, poolReview } from './search';
export { locateTalent } from './locator';
export { POOL_PURPOSE, POOL_REACH, TALENT_SEARCH, contactSuppressionKind, poolMembershipKind, prospectKind } from './kinds';
export { talentInputs } from './inputs';
