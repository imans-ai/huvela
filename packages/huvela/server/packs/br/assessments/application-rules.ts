/**
 * The Brazil Country Pack's implementation of the `assessments.applicationRules` port (ADR 0133).
 * Not legal advice; the classification of any instrument and the interpreter rule are on the
 * specialist list.
 *
 * - Lei 4.119/1962 art. 13 §1 reserves psychological methods and techniques to psychologists; CFP
 *   Resolução 31/2022 classifies an instrument as a psychological test (private, with a favourable
 *   SATEPSI opinion) or not. So an instrument applied to someone employed in Brazil needs a recorded
 *   classification: `psychological_test` (with the SATEPSI reference), `not_psychological_test`
 *   (with the Organization's own reference for its position) or `unclassified`, which is refused.
 *   The shipped instrument is `unclassified` here as shipped: Huvela takes no legal position on it.
 * - A psychological test needs a named professional whose council registration (CRP, region,
 *   number, verified by and on) is recorded, a mode its classification authorises, and a Feedback
 *   Session before the result is released (the professional releases it).
 */
import { implementPort } from '../../../kernel/country/ports';
import { type ApplicationCheck, type ApplicationFacts, type ApplicationRules, UNCLASSIFIED, applicationRulesPort } from '../../../areas/assessments/ports';
import { br } from '../pack';

const PSYCHOLOGICAL_TEST = 'psychological_test';
const NOT_PSYCHOLOGICAL_TEST = 'not_psychological_test';

/** The council of psychologists, whose registration a psychological test needs. */
const COUNCIL = 'CRP';

function checkApplication(facts: ApplicationFacts): ApplicationCheck {
  const classification = facts.classification;
  if (classification === null || classification.status === UNCLASSIFIED) return { allowed: false, reason: 'unclassified' };
  if (classification.reference === null || classification.reference.trim() === '') return { allowed: false, reason: 'reference_required' };
  if (classification.status !== PSYCHOLOGICAL_TEST) return { allowed: true };
  const professional = facts.professional;
  if (professional === null || professional.council.toUpperCase() !== COUNCIL || professional.number.trim() === '') {
    return { allowed: false, reason: 'professional_required' };
  }
  if (!classification.authorisedModes.includes(facts.mode)) return { allowed: false, reason: 'mode_not_authorised' };
  if (facts.feedback !== 'required') return { allowed: false, reason: 'feedback_required' };
  return { allowed: true };
}

const rules: ApplicationRules = {
  classificationsRequired: () => ({
    statuses: [PSYCHOLOGICAL_TEST, NOT_PSYCHOLOGICAL_TEST, UNCLASSIFIED],
    referenceRequired: [PSYCHOLOGICAL_TEST, NOT_PSYCHOLOGICAL_TEST],
  }),
  checkApplication,
};

/** A classification before any application in Brazil, and the psychologist's gates for a psychological test. */
export const brApplicationRules = implementPort(br, applicationRulesPort, rules, {
  notes: ['huvela.assessments.pack.br_notes'],
});
