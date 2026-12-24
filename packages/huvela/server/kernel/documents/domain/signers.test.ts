import { describe, expect, it } from 'vitest';
import {
  type AcceptanceRecord, bundleProblem, canonicalAcceptance, canonicalCeremony, onBehalfProblem, witnessList,
} from './acceptance';
import { isSignerRole, meansOf, signaturesComplete, signerState } from './signers';

const record: AcceptanceRecord = {
  organizationId: 'org',
  requestId: 'r',
  documentId: 'd',
  versionId: 'v',
  personId: 'p',
  level: 'acknowledgement',
  contentHash: 'h',
  statement: 's',
  agreedValue: null,
  locale: 'pt-br',
  acceptedAt: '2026-11-14T12:00:00.000Z',
  authenticationMethod: 'host_session',
  hostUserId: 'u',
  addressHash: null,
  userAgent: null,
};

describe('the canonical record of an Acceptance', () => {
  it('keeps the first form for one given alone, and covers the ceremony and the paper record otherwise', () => {
    expect(canonicalAcceptance(record).startsWith('huvela.acceptance.v1\n')).toBe(true);
    expect(canonicalAcceptance({ ...record, bundleId: null, onBehalfId: null })).toBe(canonicalAcceptance(record));
    const bundled = canonicalAcceptance({ ...record, bundleId: 'b', ceremonyHash: 'c' });
    expect(bundled.startsWith('huvela.acceptance.v2\n')).toBe(true);
    expect(bundled).toContain('bundleId="b"');
    expect(canonicalAcceptance({ ...record, onBehalfId: 'o', authenticationMethod: 'recorded_on_behalf' })).toContain('onBehalfId="o"');
  });
});

describe('a ceremony', () => {
  const items = [
    { requestId: 'b', version: 1, contentHash: 'h2', statement: 'two' },
    { requestId: 'a', version: 1, contentHash: 'h1', statement: 'one' },
  ];

  it('reads the same in any order, and differs when a version, a text or the locale moves', () => {
    expect(canonicalCeremony(items, 'en')).toBe(canonicalCeremony([...items].reverse(), 'en'));
    expect(canonicalCeremony(items, 'en')).not.toBe(canonicalCeremony(items, 'pt-br'));
    expect(canonicalCeremony(items, 'en')).not.toBe(canonicalCeremony([{ ...items[0]!, version: 2 }, items[1]!], 'en'));
    expect(canonicalCeremony(items, 'en')).not.toBe(canonicalCeremony([items[0]!], 'en'));
  });

  it('is refused empty, repeated or above the limit', () => {
    expect(bundleProblem([])).toBe('bundle_empty');
    expect(bundleProblem(['a', 'a'])).toBe('bundle_repeated');
    expect(bundleProblem(Array.from({ length: 51 }, (_, index) => `id-${index}`))).toBe('bundle_too_large');
    expect(bundleProblem(['a', 'b'])).toBeNull();
  });
});

describe('a record on someone\'s behalf', () => {
  it('needs the scan for a signature and a note for a refusal or an inability', () => {
    expect(onBehalfProblem({ outcome: 'signed', hasSignedCopy: false, note: null, witnesses: [] })).toBe('signed_copy_required');
    expect(onBehalfProblem({ outcome: 'signed', hasSignedCopy: true, note: null, witnesses: [] })).toBeNull();
    expect(onBehalfProblem({ outcome: 'refused', hasSignedCopy: false, note: null, witnesses: ['A'] })).toBe('note_required');
    expect(onBehalfProblem({ outcome: 'unable', hasSignedCopy: false, note: 'Arm in a cast', witnesses: [] })).toBeNull();
    expect(onBehalfProblem({ outcome: 'refused', hasSignedCopy: false, note: 'x', witnesses: ['1', '2', '3', '4', '5', '6'] })).toBe('too_many_witnesses');
    expect(witnessList([' Ana ', '', 'Ana', 'Bruno'])).toEqual(['Ana', 'Bruno']);
  });
});

describe('a Required Signer', () => {
  it('is signed by the means of its Acceptance, or declined on paper', () => {
    expect(signerState({ requestState: 'accepted', acceptedBy: 'host_session', onBehalf: null, versionInForce: true })).toEqual({ state: 'signed', means: 'in_app' });
    expect(signerState({ requestState: 'accepted', acceptedBy: 'recorded_on_behalf', onBehalf: 'signed', versionInForce: true })).toEqual({ state: 'signed', means: 'on_behalf' });
    expect(signerState({ requestState: null, acceptedBy: null, onBehalf: 'signed', versionInForce: true })).toEqual({ state: 'signed', means: 'on_behalf' });
    expect(signerState({ requestState: 'refused', acceptedBy: null, onBehalf: 'refused', versionInForce: true })).toEqual({ state: 'refused', means: 'on_behalf' });
    expect(meansOf('signature_provider')).toBe('provider');
    expect(meansOf('kiosk_pin')).toBe('kiosk');
  });

  it('is pending, superseded with its version, or withdrawn with its request', () => {
    expect(signerState({ requestState: 'pending', acceptedBy: null, onBehalf: null, versionInForce: true }).state).toBe('pending');
    expect(signerState({ requestState: null, acceptedBy: null, onBehalf: null, versionInForce: false }).state).toBe('superseded');
    expect(signerState({ requestState: 'superseded', acceptedBy: null, onBehalf: null, versionInForce: false }).state).toBe('superseded');
    expect(signerState({ requestState: 'withdrawn', acceptedBy: null, onBehalf: null, versionInForce: true }).state).toBe('withdrawn');
  });

  it('completes a version only when every signer signed', () => {
    expect(signaturesComplete([])).toBe(false);
    expect(signaturesComplete(['signed', 'pending'])).toBe(false);
    expect(signaturesComplete(['signed', 'signed'])).toBe(true);
    expect(isSignerRole('technical_responsible')).toBe(true);
    expect(isSignerRole('Technical')).toBe(false);
  });
});
