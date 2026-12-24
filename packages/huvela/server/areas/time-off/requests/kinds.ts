/**
 * The subject kind of the group's record (ADR 0013), registered from its composition file; the
 * number series of requests; and the pages a request opens.
 */
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { defineNumberSeries } from '../../../kernel/numbering';

export const requestKind = defineSubjectKind('time_off_request');

/** `2026/00042`: one series per year, never a key. */
export const requestSeries = defineNumberSeries({ code: 'time-off.request', scope: ['year'], format: '{year}/{seq:5}' });

export const myRequestPage = (requestId: Id | string) => `/huvela/me/time-off/${requestId}`;
export const TEAM_PAGE = '/huvela/team/time-off';
