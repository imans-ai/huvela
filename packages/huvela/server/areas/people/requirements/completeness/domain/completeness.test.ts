import { describe, expect, it } from 'vitest';
import {
  type CompletenessRequirement, type DocumentRequirementState, blocking, capabilityFinding, documentFindings, fieldFindings, sortFindings,
  unsupportedPurposeFinding,
} from './completeness';

const REL = 'rel-1';

const state = (over: Partial<DocumentRequirementState>): DocumentRequirementState => ({
  key: 'pack:generic:identity_document',
  type: 'identity_document',
  labelKey: 'label',
  source: 'pack',
  severity: 'block',
  state: 'missing',
  ...over,
});

describe('document findings', () => {
  it('gives a finding per open state with its fix, the requirement\'s severity, and only a warning when expiring', () => {
    const findings = documentFindings(REL, 'confirmation', [
      state({ key: 'a', state: 'missing' }),
      state({ key: 'b', state: 'invalid' }),
      state({ key: 'c', state: 'unverified', source: 'organization' }),
      state({ key: 'd', state: 'expiring' }),
      state({ key: 'e', state: 'satisfied' }),
      state({ key: 'f', state: 'held_outside' }),
    ]);
    expect(findings.map(item => [item.requirement.key, item.status, item.severity, item.source, item.fix.kind])).toEqual([
      ['document:a', 'missing', 'block', 'pack', 'request_document'],
      ['document:b', 'invalid', 'block', 'pack', 'renew_document'],
      ['document:c', 'unverified', 'block', 'organization', 'review_document'],
      ['document:d', 'expiring', 'warn', 'pack', 'renew_document'],
    ]);
    expect(findings.every(item => item.blocks === 'confirmation' && item.requirement.documentType === 'identity_document')).toBe(true);
  });

  it('a warning requirement never blocks', () => {
    expect(blocking(documentFindings(REL, 'confirmation', [state({ severity: 'warn' })]))).toEqual([]);
  });
});

describe('field findings', () => {
  const requirements: CompletenessRequirement[] = [
    { key: 'legal_name', purpose: 'confirmation', categories: null, kinds: null, field: 'legal_name', severity: 'block', labelKey: 'name' },
    { key: 'birth_date', purpose: 'confirmation', categories: null, kinds: ['intern'], field: 'birth_date', severity: 'block', labelKey: 'birth' },
    { key: 'nationality', purpose: 'confirmation', categories: ['regular'], kinds: null, field: 'nationality', severity: 'block', labelKey: 'nat' },
    { key: 'pis', purpose: 'confirmation', categories: null, kinds: null, field: 'pis_number', severity: 'block', labelKey: 'pis' },
    { key: 'bank', purpose: 'payroll', categories: null, kinds: null, field: 'legal_name', severity: 'block', labelKey: 'bank' },
  ];

  it('reports a missing field with its severity, one that cannot be told as unverified, and a field Huvela cannot check', () => {
    const findings = fieldFindings(REL, 'confirmation', requirements, { kind: 'employee', category: 'regular' }, { legal_name: false, nationality: null }, 'generic');
    expect(findings.map(item => [item.requirement.key, item.status, item.severity, item.fix.kind])).toEqual([
      ['field:generic:legal_name', 'missing', 'block', 'edit_record'],
      ['field:generic:nationality', 'unverified', 'warn', 'edit_record'],
      ['field:generic:pis', 'unverified', 'warn', 'configure_pack'],
    ]);
  });

  it('applies a requirement only to its kinds, categories and purpose', () => {
    const findings = fieldFindings(REL, 'confirmation', requirements, { kind: 'intern', category: 'trainee' }, { legal_name: true, birth_date: false }, 'generic');
    expect(findings.map(item => item.requirement.key)).toEqual(['field:generic:birth_date', 'field:generic:pis']);
  });
});

describe('capabilities and purposes', () => {
  it('reports a pack without the port and an unregistered purpose as findings, never as complete', () => {
    expect(capabilityFinding(REL, 'confirmation', 'br')).toMatchObject({ requirement: { key: 'capability:people.requirements', field: 'br' }, status: 'unverified', severity: 'warn', source: 'area' });
    expect(unsupportedPurposeFinding(REL, 'payroll')).toMatchObject({ requirement: { key: 'capability:purpose:payroll' }, blocks: 'payroll', source: 'area' });
  });

  it('sorts blocking findings first, then by status and key', () => {
    const findings = sortFindings([
      ...documentFindings(REL, 'confirmation', [state({ key: 'z', state: 'expiring' }), state({ key: 'y', state: 'unverified', severity: 'warn' })]),
      ...documentFindings(REL, 'confirmation', [state({ key: 'b', state: 'invalid' }), state({ key: 'a', state: 'missing' })]),
    ]);
    expect(findings.map(item => item.requirement.key)).toEqual(['document:a', 'document:b', 'document:y', 'document:z']);
  });
});
