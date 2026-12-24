/**
 * The subject kinds of the governance area's records (ADR 0013), registered from its composition
 * file; the number series of their protocols; the Catalog of optional consent purposes; and the
 * "today" the area decides standings on.
 */
import { defineCatalogKind } from '../../kernel/catalog';
import type { Context } from '../../kernel/http';
import { defineSubjectKind } from '../../kernel/ids';
import { defineNumberSeries } from '../../kernel/numbering';
import { type LocalDate, TimeZone, today } from '../../kernel/time';

export const dataSubjectRequestKind = defineSubjectKind('data_subject_request');
export const consentKind = defineSubjectKind('consent');
export const incidentRecordKind = defineSubjectKind('incident_record');

/** Data-subject request protocols, numbered per year (`2026/00001`). */
export const requestProtocol = defineNumberSeries({ code: 'governance.request_protocol', scope: ['year'], format: '{year}/{seq:5}' });
/** Incident record protocols, numbered per year (`INC-2026/0001`). */
export const incidentProtocol = defineNumberSeries({ code: 'governance.incident_protocol', scope: ['year'], format: 'INC-{year}/{seq:4}' });

/** The optional processing purposes a consent may cover; the Organization adds its own. */
export const consentPurpose = defineCatalogKind({ key: 'governance.consent_purpose', labelKey: 'huvela.governance.consents.purpose_kind' });

/** The starter purposes every Organization gets: genuinely optional processing (section 3.2 of the LGPD research). */
export const STARTER_PURPOSES = ['internal_communication_image', 'internal_community', 'partner_offers', 'talent_pool'] as const;

/**
 * The date standings are decided on: the UTC date, one for the whole Organization. Deadlines run in
 * days, and a request's own dates are local dates the person gave.
 */
export const governanceToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
