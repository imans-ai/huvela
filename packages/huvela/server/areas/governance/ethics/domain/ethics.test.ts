import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { type ReferralFacts, channelStatus, referralRefusal, takeUpRefusal } from './ethics';

const id = '0190f0a0-0000-7000-8000-000000000001' as Id;
const facts = (extra: Partial<ReferralFacts> = {}): ReferralFacts => ({ area: 'services', ref: null, text: 'Relato', shareReporter: false, reporterPersonId: null, ...extra });

describe('an Ethics Referral', () => {
  it('needs the area\'s record or a text', () => {
    expect(referralRefusal(facts())).toBeNull();
    expect(referralRefusal(facts({ text: null, ref: { kind: 'service_request', id } }))).toBeNull();
    expect(referralRefusal(facts({ text: null }))).toMatchObject({ rule: 'ethics_record_or_text_required', field: null });
  });

  it('comes from an area that may refer, with a well-formed record', () => {
    expect(referralRefusal(facts({ area: 'payroll' }))).toMatchObject({ rule: 'ethics_unknown_source', field: ['source', 'area'] });
    expect(referralRefusal(facts({ ref: { kind: 'Service-Request', id } }))).toMatchObject({ rule: 'ethics_source_record_invalid' });
    expect(referralRefusal(facts({ text: 'x'.repeat(8001) }))).toMatchObject({ rule: 'ethics_text_too_long', field: ['text'] });
  });

  it('carries the reporter exactly when they consented', () => {
    expect(referralRefusal(facts({ shareReporter: true, reporterPersonId: id }))).toBeNull();
    expect(referralRefusal(facts({ shareReporter: true }))).toMatchObject({ code: 'invalid_input', rule: 'ethics_reporter_required' });
    expect(referralRefusal(facts({ reporterPersonId: id }))).toMatchObject({ code: 'domain_rule_violated', rule: 'ethics_reporter_without_consent' });
  });

  it('is taken up once', () => {
    expect(takeUpRefusal('received')).toBeNull();
    expect(takeUpRefusal('taken_up')).toBe('ethics_already_taken_up');
  });
});

describe('the channel\'s status', () => {
  it('is configured with an address, and receiving only when configured and switched on', () => {
    expect(channelStatus(null)).toEqual({ configured: false, receiving: false, address: null });
    expect(channelStatus({ address: ' ', receiving: true })).toEqual({ configured: false, receiving: false, address: null });
    expect(channelStatus({ address: 'canal@example.test', receiving: false })).toEqual({ configured: true, receiving: false, address: 'canal@example.test' });
    expect(channelStatus({ address: 'canal@example.test', receiving: true })).toMatchObject({ receiving: true });
  });
});
