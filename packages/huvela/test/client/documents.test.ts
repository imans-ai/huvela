/**
 * The pure part of the documents screens: a Document's name, badge colours, the checks made on a
 * chosen file before it is sent, and base64.
 */
import { describe, expect, it } from 'vitest';
import {
  MAX_FILE_BYTES, documentName, expiryColor, fileProblem, requestColor, toBase64, typeLabel, versionColor,
} from '../../app/kernel/documents/forms';

const copy: Record<string, string> = { 'huvela.documents.types.employment_contract': 'Employment contract' };
const label = (key: string) => copy[key] ?? key;

describe('names', () => {
  it('shows the title, else the type\'s label, else the type\'s own code', () => {
    expect(documentName({ title: 'Signed contract', type: 'employment_contract' }, label)).toBe('Signed contract');
    expect(documentName({ title: null, type: 'employment_contract' }, label)).toBe('Employment contract');
    expect(typeLabel('union_card', label)).toBe('union_card');
  });
});

describe('badges', () => {
  it('colours expiry, requests and versions by what needs attention', () => {
    expect([expiryColor('expired'), expiryColor('expiring'), expiryColor('valid'), expiryColor('none')]).toEqual(['error', 'warning', 'neutral', 'neutral']);
    expect(requestColor({ state: 'open', overdue: true })).toBe('error');
    expect(requestColor({ state: 'open', overdue: false })).toBe('warning');
    expect(requestColor({ state: 'submitted', overdue: false })).toBe('info');
    expect([versionColor('issued'), versionColor('draft'), versionColor('rejected')]).toEqual(['success', 'info', 'error']);
  });
});

describe('a chosen file', () => {
  it('is refused before it is sent when missing or over the limit', () => {
    expect(fileProblem(null)).toBe('no_file');
    expect(fileProblem({ size: MAX_FILE_BYTES + 1 })).toBe('too_large');
    expect(fileProblem({ size: 1200 })).toBeNull();
  });

  it('is sent as base64', () => {
    expect(toBase64(new TextEncoder().encode('%PDF-'))).toBe('JVBERi0=');
  });
});
