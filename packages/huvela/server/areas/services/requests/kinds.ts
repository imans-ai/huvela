/**
 * What the `requests` group declares (ADR 0013): the subject kind of a Service Request, the one
 * Protocol Number series of the Organization, the pages a request opens and the i18n prefix of its
 * copy.
 */
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { defineNumberSeries } from '../../../kernel/numbering';

export const requestKind = defineSubjectKind('service_request');
export const opinionKind = defineSubjectKind('service_opinion_request');

/**
 * The Protocol Number (invariant 5): one series per Organization and year, `2026/000042`. It
 * carries no Desk or Service prefix, which would reveal that a restricted Desk exists.
 */
export const protocolSeries = defineNumberSeries({ code: 'services.request', scope: ['year'], format: '{year}/{seq:6}' });

export const myRequestPage = (id: Id | string) => `/huvela/me/requests/${id}`;
export const deskRequestPage = (id: Id | string) => `/huvela/services/requests/${id}`;

/** The i18n prefix of this group's copy (`i18n/locales/<locale>/services-requests.json`). */
export const REQUESTS_KEY = 'huvela.services.requests';
export const HANDLING_KEY = 'huvela.services.handling';

/** How long an unsent form is kept. */
export const DRAFT_DAYS = 7;
