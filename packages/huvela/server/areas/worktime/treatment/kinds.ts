/**
 * Subject kinds, page addresses and the watched streams of the `treatment` group (ADR 0044). The
 * streams are declared here, by the writer of their facts: a closed Time Sheet watches them and
 * gets a Period Impact when a treatment or a Declared Time lands in its interval.
 */
import { defineSubjectKind } from '../../../kernel/ids';
import { defineStream } from '../../../kernel/periods';

export const treatmentRequestKind = defineSubjectKind('worktime_treatment_request');
export const declaredTimeKind = defineSubjectKind('worktime_declared_time');
export const contestKind = defineSubjectKind('worktime_contest');
export const justificationKind = defineSubjectKind('worktime_justification');

export const treatmentStream = defineStream('worktime.treatment');
export const declaredTimeStream = defineStream('worktime.declared_time');

export const MY_REQUESTS_PAGE = '/huvela/me/time/requests';
export const TEAM_REQUESTS_PAGE = '/huvela/team/time/requests';
export const TIME_REQUESTS_PAGE = '/huvela/time/requests';
