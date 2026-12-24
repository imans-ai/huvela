/**
 * The subject kinds of the Ethics channel's records (ADR 0013), registered from the area's
 * `registration.ts`, and the number series of the referrals' protocols.
 */
import { defineSubjectKind } from '../../../kernel/ids';
import { defineNumberSeries } from '../../../kernel/numbering';

export const ethicsChannelKind = defineSubjectKind('ethics_channel');
export const ethicsReferralKind = defineSubjectKind('ethics_referral');

/** Ethics Referral protocols, numbered per year (`ETH-2026/0001`), for the handlers only. */
export const ethicsProtocol = defineNumberSeries({ code: 'governance.ethics_protocol', scope: ['year'], format: 'ETH-{year}/{seq:4}' });
