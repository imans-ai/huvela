/**
 * Processing Registry declarations of operation group `templates` of the `performance` area:
 *
 * - `performance.template_history`: who published each Rating Scale and template version, saved
 *   each draft and each Review Programme (the Host User id, `directory`), kept with the templates
 *   for their history. No Person is the subject, so there is no export or erase handler.
 *
 * Spread into the area's `privacy.ts`.
 */
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { performanceRatingScale, performanceReviewProgramme, performanceTemplate, performanceTemplateVersion } from './schema';

export const privacy = [
  {
    activity: 'performance.template_history',
    purposeKey: 'huvela.performance.privacy.template_history',
    dataClasses: ['directory'],
    tables: [performanceRatingScale, performanceTemplate, performanceTemplateVersion, performanceReviewProgramme],
    legalBasis: 'legitimate_interest',
    retention: 'performance.template_history',
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
