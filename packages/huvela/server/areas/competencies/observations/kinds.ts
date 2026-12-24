/**
 * What the files of operation group `observations` share: the subject kinds of its records, the
 * Permission of direct assessments, the kinds a direct assessment and a Reference Person accept,
 * and the notification to the assessed person. Internal to the group.
 */
import type { PermissionCode } from '@imans/app-kit';
import { defineSubjectKind } from '../../../kernel/ids';
import { defineNotificationType } from '../../../kernel/notifications';
import type { CompetencyKind } from '../schema';

export const competencyObservationKind = defineSubjectKind('competency_observation');
export const competencyReferencePersonKind = defineSubjectKind('competency_reference_person');
export const competencyTagMappingKind = defineSubjectKind('competency_tag_mapping');

/**
 * Records a direct assessment (ADR 0120). Registered with the reporting-line rule writing, so the
 * line manager uses it without a Grant; an HR holder needs a Grant that covers the relationship
 * and the class `performance`. Never about oneself.
 */
export const ASSESS_CAPABILITY: PermissionCode = 'huvela.competencies.assess';

/** The kinds a direct assessment and a Reference Person label accept; a competency with no kind accepts neither. */
export const DIRECT_KINDS: readonly CompetencyKind[] = ['knowledge', 'skill'];

/** The longest note or response kept. */
export const NOTE_MAX = 2000;

/** Days after its confirmation a Reference Person label reads as stale. */
export const REFERENCE_STALE_DAYS = 365;

/** Where the person reads their own competencies. */
export const MY_COMPETENCIES_PAGE = '/huvela/me/competencies';

/** To the assessed person, at once. */
export const directAssessmentType = defineNotificationType({
  key: 'competencies.direct_assessment',
  labelKey: 'huvela.competencies.notifications.direct_assessment.label',
  descriptionKey: 'huvela.competencies.notifications.direct_assessment.description',
  titleKey: 'huvela.competencies.notifications.direct_assessment.title',
  bodyKey: 'huvela.competencies.notifications.direct_assessment.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { assessedOn: null },
  capability: 'huvela.competencies.view',
  link: () => MY_COMPETENCIES_PAGE,
});
