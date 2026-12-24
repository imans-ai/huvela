/**
 * The governance client's pure logic: form states into route inputs, the client schemas, and the
 * label of a consent purpose.
 */
import { describe, expect, it } from 'vitest';
import { holdInput, incidentSchema, overlayInput, purposeText, requestInput, requestSchema } from '../../app/areas/governance/forms';
import { actionTree, actorItems, codeItems, purposeMatches } from '../../app/areas/governance/lists';

describe('governance forms', () => {
  it('send a request without the receiving Legal Entity among the others, and blank details as none', () => {
    const state = requestSchema.parse({
      personId: 'p', legalEntityId: 'a', otherLegalEntityIds: ['a', 'b'], right: 'access', channel: 'email', receivedOn: '2026-11-10', details: '  ',
    });
    expect(requestInput(state)).toEqual({ personId: 'p', legalEntityId: 'a', otherLegalEntityIds: ['b'], right: 'access', channel: 'email', receivedOn: '2026-11-10', details: null });
  });

  it('send a hold that names nothing as a hold over everything', () => {
    expect(holdInput({ personId: '', legalEntityId: '', activity: '', reason: ' Fiscalização ' })).toEqual({
      scope: { personId: null, legalEntityId: null, activity: null },
      reason: 'Fiscalização',
    });
  });

  it('send an overlay with one recipient per line and the retention as a number', () => {
    const input = overlayInput({
      from: '2026-11-14', controller: '', privacyOfficer: 'dpo@taruvel.example', recipients: 'Escritório de folha\n\n Operadora de benefícios ', legalBasisNotes: '', retentionMonths: '72', reason: '',
    }, { legalEntityId: 'le', activity: 'audit.events' });
    expect(input).toMatchObject({ controller: null, privacyOfficer: 'dpo@taruvel.example', recipients: ['Escritório de folha', 'Operadora de benefícios'], retentionMonths: 72 });
  });

  it('refuse an incident without a Legal Entity', () => {
    const result = incidentSchema.safeParse({ legalEntityIds: [], title: 'x', description: '', detectedAt: '2026-11-12T10:00', awareOn: '2026-11-12', dataClasses: [], subjectsAffected: '' });
    expect(result.success).toBe(false);
  });

  it('label a purpose by its copy key, or by what the Organization typed', () => {
    const t = (key: string) => `t:${key}`;
    expect(purposeText({ key: 'huvela.x', labels: {} }, t, 'en')).toBe('t:huvela.x');
    expect(purposeText({ key: null, labels: { 'pt-br': 'Clube', 'en': 'Club' } }, t, 'en')).toBe('Club');
    expect(purposeText({ key: null, labels: { 'pt-br': 'Clube' } }, t, 'es')).toBe('Clube');
  });
});

describe('governance list filters', () => {
  it('group the audit actions by module, the leaves being the codes the server matches', () => {
    const tree = actionTree(['privacy.legal_hold.placed', 'governance.incident_record.recorded', 'privacy.legal_hold.lifted', 'privacy.legal_hold.placed'], module => module.toUpperCase());
    expect(tree).toEqual([
      { value: 'module:governance', label: 'GOVERNANCE', children: [{ value: 'governance.incident_record.recorded', label: 'incident_record.recorded' }] },
      {
        value: 'module:privacy',
        label: 'PRIVACY',
        children: [{ value: 'privacy.legal_hold.lifted', label: 'legal_hold.lifted' }, { value: 'privacy.legal_hold.placed', label: 'legal_hold.placed' }],
      },
    ]);
  });

  it('list people by name before machines', () => {
    const items = actorItems([
      { id: 'job:sweep', kind: 'machine', name: null, label: 'Disposal sweep' },
      { id: 'u-2', kind: 'user', name: 'Bruno', label: null },
      { id: 'u-1', kind: 'user', name: 'Ana', label: null },
      { id: 'u-3', kind: 'user', name: null, label: null },
    ], () => 'System');
    expect(items.map(item => item.label)).toEqual(['Ana', 'Bruno', 'u-3', 'Disposal sweep']);
  });

  it('label fixed codes in their order', () => {
    expect(codeItems(['open', 'closed'], code => `t:${code}`)).toEqual([{ value: 'open', label: 't:open' }, { value: 'closed', label: 't:closed' }]);
  });

  it('match a search against the purposes in the viewer\'s language, ignoring case and accents', () => {
    const activities = [
      { activity: 'governance.requests', purposeKey: 'requests' },
      { activity: 'audit.events', purposeKey: 'audit' },
    ];
    const labels: Record<string, string> = { requests: 'Atender pedidos de titulares', audit: 'Trilha de auditoria' };
    const label = (key: string) => labels[key] ?? key;
    expect(purposeMatches(activities, 'PEDIDOS titulares', label)).toEqual(['governance.requests']);
    expect(purposeMatches(activities, 'auditória', label)).toEqual(['audit.events']);
    expect(purposeMatches(activities, 'folha', label)).toEqual([]);
    expect(purposeMatches(activities, '  ', label)).toEqual([]);
  });
});
