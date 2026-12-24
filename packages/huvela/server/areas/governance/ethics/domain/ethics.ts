/**
 * The rules of an Ethics Referral and of the Ethics channel's status, as pure functions.
 *
 * A referral comes from one of the areas that may refer (each named by its folder), with an
 * optional reference to its own record and a text; it needs the record or a non-empty text. The
 * reporter is passed only when they consented: a reporter without consent, or consent without a
 * reporter, is refused rather than silently changed, so the calling area learns of its mistake.
 *
 * Lei 14.457/2022 art. 23:
 * the channel keeps the reporter's identity apart and never routes a report to the people it names.
 */
import type { Id } from '../../../../kernel/ids';

/** The areas that refer a matter to the channel: the HR desk, the intranet's moderation, climate's comment review, safety's triage. */
export const ETHICS_SOURCES = ['services', 'intranet', 'climate', 'safety'] as const;
export type EthicsSource = (typeof ETHICS_SOURCES)[number];

/** `received` until a handler takes the referral up into the channel's own procedure. */
export const REFERRAL_STATES = ['received', 'taken_up'] as const;
export type ReferralState = (typeof REFERRAL_STATES)[number];

/** The longest text a referral carries. */
export const REFERRAL_TEXT_MAX = 8000;

/** The longest address of the channel (a link, an e-mail, a phone number with a short note). */
export const CHANNEL_ADDRESS_MAX = 500;

/** A record of the referring area: its subject kind and id. */
export interface ReferralRecord {
  readonly kind: string;
  readonly id: Id;
}

/** What the referring area passes, before any check. */
export interface ReferralFacts {
  readonly area: string;
  readonly ref: ReferralRecord | null;
  /** Trimmed, `null` when empty. */
  readonly text: string | null;
  readonly shareReporter: boolean;
  readonly reporterPersonId: Id | null;
}

/** Why a referral is refused, with the field a form would mark. */
export interface ReferralRefusal {
  readonly code: 'invalid_input' | 'domain_rule_violated';
  readonly rule: string;
  readonly field: readonly string[] | null;
}

const SUBJECT_KIND = /^[a-z][a-z0-9_]*$/;

export const isEthicsSource = (value: string): value is EthicsSource => (ETHICS_SOURCES as readonly string[]).includes(value);

/** The first rule a referral breaks, or `null` when it may be received. */
export function referralRefusal(facts: ReferralFacts): ReferralRefusal | null {
  if (!isEthicsSource(facts.area)) return { code: 'invalid_input', rule: 'ethics_unknown_source', field: ['source', 'area'] };
  if (facts.ref !== null && (!SUBJECT_KIND.test(facts.ref.kind) || facts.ref.kind.length > 64)) {
    return { code: 'invalid_input', rule: 'ethics_source_record_invalid', field: ['source', 'ref', 'kind'] };
  }
  if (facts.text !== null && facts.text.length > REFERRAL_TEXT_MAX) return { code: 'invalid_input', rule: 'ethics_text_too_long', field: ['text'] };
  if (facts.ref === null && facts.text === null) return { code: 'invalid_input', rule: 'ethics_record_or_text_required', field: null };
  if (facts.shareReporter && facts.reporterPersonId === null) return { code: 'invalid_input', rule: 'ethics_reporter_required', field: ['reporterPersonId'] };
  if (!facts.shareReporter && facts.reporterPersonId !== null) {
    return { code: 'domain_rule_violated', rule: 'ethics_reporter_without_consent', field: ['reporterPersonId'] };
  }
  return null;
}

/** The channel as configured, or `null` when the Organization has none. */
export interface ChannelFacts {
  readonly address: string;
  readonly receiving: boolean;
}

/** What the harassment-prevention duty's evidence slot reads: no case data. */
export interface ChannelStatus {
  /** The Organization has a channel with an address. */
  readonly configured: boolean;
  /** It is configured and takes Ethics Referrals now. */
  readonly receiving: boolean;
  /** Where a person reports, for the areas that point to the channel; `null` when not configured. */
  readonly address: string | null;
}

export function channelStatus(channel: ChannelFacts | null): ChannelStatus {
  if (channel === null || channel.address.trim() === '') return { configured: false, receiving: false, address: null };
  return { configured: true, receiving: channel.receiving, address: channel.address };
}

/** Why a referral cannot be taken up, or `null`. */
export function takeUpRefusal(state: ReferralState): string | null {
  return state === 'taken_up' ? 'ethics_already_taken_up' : null;
}
