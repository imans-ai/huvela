/**
 * What the onboarding group declares (ADR 0013): the subject kinds of its records, the Journey
 * Action keys it provides, and its typed errors
 * (`huvela.journeys.onboarding.errors.<rule>`, naming the field when a rule is about an input).
 */
import type { PermissionCode } from '@imans/app-kit';
import { HuvelaError, type ErrorParams } from '../../../kernel/errors';
import { defineSubjectKind } from '../../../kernel/ids';

export const briefKind = defineSubjectKind('journeys_brief');
export const checkInKind = defineSubjectKind('journeys_check_in');
export const trialReviewKind = defineSubjectKind('journeys_trial_review');

/** The Journey Actions this group provides. */
export const ACTIONS = {
  brief: 'journeys.first_day_brief',
  buddy: 'journeys.choose_buddy',
  checkIn: 'journeys.check_in',
  policies: 'journeys.policy_acceptances',
} as const;

/** The Journey Role the buddy holds. */
export const BUDDY_ROLE = 'buddy';

/** The Request Type HR decides a Trial Review through. */
export const TRIAL_DECISION = 'journeys.trial_decision';

export const teamJourneyPage = (id: string) => `/huvela/team/journeys/${id}`;
export const TRIAL_REVIEWS_PAGE = '/huvela/journeys/trial-reviews';

const KEY = 'huvela.journeys.onboarding.errors';

export function refuse(code: 'invalid_input' | 'domain_rule_violated' | 'no_access', rule: string, field: readonly (string | number)[] | null = null, params: ErrorParams = {}): HuvelaError {
  const i18nKey = `${KEY}.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `journeys.onboarding: ${rule}`,
    details: field ? { rule, issues: [{ path: field.map(String), code: rule, message: i18nKey }] } : { rule },
  });
}

export type OnboardingSubject = 'journey' | 'journeys_brief' | 'journeys_check_in' | 'journeys_trial_review';

export function notFound(subject: OnboardingSubject): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `journeys.onboarding: no ${subject}` });
}

export function noPermission(permission: PermissionCode): HuvelaError {
  return new HuvelaError('no_permission', { params: { permission }, message: `journeys.onboarding: needs ${permission}` });
}
