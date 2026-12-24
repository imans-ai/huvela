import { describe, expect, it } from 'vitest';
import {
  type AcceptanceRecord, KIOSK_LEVELS, acceptable, boundedUserAgent, canonicalAcceptance, higherLevel, levelAvailable, requiredLevel, statementFor,
  statementLocale,
} from './acceptance';
import { RENDERER_VERSION, escapeHtml, parseBody, renderTemplate, renderText } from './templates';

describe('the level an Acceptance needs', () => {
  it('is what was declared, an acknowledgement when nothing was', () => {
    expect(requiredLevel({})).toBe('acknowledgement');
    expect(requiredLevel({ declared: 'simple_signature' })).toBe('simple_signature');
  });

  it('is raised by the Country Pack for the document type, never lowered', () => {
    expect(requiredLevel({ declared: 'acknowledgement', packMinimum: 'simple_signature' })).toBe('simple_signature');
    expect(requiredLevel({ declared: 'qualified_signature', packMinimum: 'simple_signature' })).toBe('qualified_signature');
    expect(requiredLevel({ declared: null, packMinimum: null })).toBe('acknowledgement');
    expect(higherLevel('acknowledgement', 'qualified_signature')).toBe('qualified_signature');
  });

  it('is available built in up to the simple signature; the qualified one needs a provider', () => {
    expect(levelAvailable('simple_signature', [])).toBe(true);
    expect(levelAvailable('qualified_signature', [])).toBe(false);
    expect(levelAvailable('qualified_signature', ['qualified_signature'])).toBe(true);
  });
});

describe('the statement', () => {
  it('differs by level and locale and names the agreed value', () => {
    const acknowledgement = statementFor('acknowledgement', 'pt-br', null);
    expect(acknowledgement).toContain('tomei ciência');
    expect(statementFor('simple_signature', 'pt-br', null)).toContain('assinando-o eletronicamente');
    expect(statementFor('acknowledgement', 'en', null)).toContain('taken note');
    expect(statementFor('simple_signature', 'es', '20 + 10 días')).toMatch(/Valor acordado: 20 \+ 10 días$/);
  });

  it('falls back to Portuguese for a locale it is not written in', () => {
    expect(statementLocale('EN')).toBe('en');
    expect(statementLocale('fr')).toBe('pt-br');
    expect(statementLocale(null)).toBe('pt-br');
  });
});

describe('accepting', () => {
  const request = { state: 'pending' as const, level: 'acknowledgement' as const, versionId: 'v2', contentHash: 'abc' };
  const facts = { currentVersionId: 'v2', shownHash: 'ABC', confirmed: true };

  it('is allowed for the version in force, the text shown, a built-in level and a confirmation', () => {
    expect(acceptable(request, facts)).toEqual({ ok: true });
  });

  it('refuses a superseded version, other text, a closed request, a provider level and no confirmation', () => {
    expect(acceptable(request, { ...facts, currentVersionId: 'v3' })).toEqual({ refused: 'version_superseded' });
    expect(acceptable({ ...request, state: 'superseded' }, facts)).toEqual({ refused: 'version_superseded' });
    expect(acceptable({ ...request, state: 'accepted' }, facts)).toEqual({ refused: 'acceptance_closed' });
    expect(acceptable(request, { ...facts, shownHash: 'abd' })).toEqual({ refused: 'content_changed' });
    expect(acceptable({ ...request, level: 'qualified_signature' }, facts)).toEqual({ refused: 'level_not_available' });
    expect(acceptable(request, { ...facts, confirmed: false })).toEqual({ refused: 'confirmation_required' });
  });

  it('has a canonical record that changes with any field', () => {
    const record: AcceptanceRecord = {
      organizationId: 'org', requestId: 'r', documentId: 'd', versionId: 'v', personId: 'p', level: 'acknowledgement', contentHash: 'abc',
      statement: 'I read it.', agreedValue: null, locale: 'en', acceptedAt: '2026-11-14T12:00:00.000Z', authenticationMethod: 'host_session',
      hostUserId: 'u', addressHash: null, userAgent: 'Browser/1',
    };
    const canonical = canonicalAcceptance(record);
    for (const key of Object.keys(record) as (keyof AcceptanceRecord)[]) {
      expect(canonicalAcceptance({ ...record, [key]: `${String(record[key])}x` })).not.toBe(canonical);
    }
  });

  it('keeps the first form of a record given in the app, and names the Device of one given at a kiosk', () => {
    const record: AcceptanceRecord = {
      organizationId: 'org', requestId: 'r', documentId: 'd', versionId: 'v', personId: 'p', level: 'acknowledgement', contentHash: 'abc',
      statement: 'I read it.', agreedValue: null, locale: 'en', acceptedAt: '2026-11-14T12:00:00.000Z', authenticationMethod: 'host_session',
      hostUserId: 'u', addressHash: null, userAgent: 'Browser/1',
    };
    expect(canonicalAcceptance({ ...record, deviceId: null })).toBe(canonicalAcceptance(record));
    expect(canonicalAcceptance(record)).toMatch(/^huvela\.acceptance\.v1\n/);
    const kiosk = canonicalAcceptance({ ...record, authenticationMethod: 'kiosk_pin', hostUserId: 'device:k', deviceId: 'k' });
    expect(kiosk).toMatch(/^huvela\.acceptance\.v3\n/);
    expect(kiosk).toContain('deviceId="k"');
    expect(canonicalAcceptance({ ...record, authenticationMethod: 'kiosk_pin', hostUserId: 'device:k', deviceId: 'k2' })).not.toBe(kiosk);
    expect(KIOSK_LEVELS).toEqual(['acknowledgement']);
  });

  it('bounds the user agent it keeps', () => {
    expect(boundedUserAgent('  ')).toBeNull();
    expect(boundedUserAgent('x'.repeat(1000))).toHaveLength(400);
  });
});

describe('templates', () => {
  const registered = new Set(['person.name', 'legal_entity.name', 'document.date']);

  it('lists the registered Merge Fields a body names', () => {
    expect(parseBody('Dear {{ person.name }}, {{legal_entity.name}} thanks {{ person.name }}.', registered)).toEqual({ fields: ['person.name', 'legal_entity.name'] });
    expect(parseBody('No fields at all.', registered)).toEqual({ fields: [] });
  });

  it('refuses expressions, unknown fields, stray braces and an empty body', () => {
    expect(parseBody('{{ person.name | upper }}', registered)).toMatchObject({ refused: 'merge_expression_refused' });
    expect(parseBody('{{ salary * 2 }}', registered)).toMatchObject({ refused: 'merge_expression_refused' });
    expect(parseBody('{{ if person.name }}', registered)).toMatchObject({ refused: 'merge_expression_refused' });
    expect(parseBody('{{ person.salary }}', registered)).toEqual({ refused: 'merge_field_unknown', at: 'person.salary' });
    expect(parseBody('Hello {{ person.name }', registered)).toMatchObject({ refused: 'merge_braces_unbalanced' });
    expect(parseBody('  \n ', registered)).toMatchObject({ refused: 'template_empty' });
  });

  it('merges values escaped, as paragraphs in a fixed page', () => {
    const merged = renderTemplate({ title: 'Letter', body: 'Dear {{ person.name }},\nwelcome.\n\n<b>Bye</b>', values: { 'person.name': 'Ana <script>' }, language: 'pt-BR' });
    expect('html' in merged && merged.html).toContain('<p>Dear Ana &lt;script&gt;,<br>welcome.</p>\n<p>&lt;b&gt;Bye&lt;/b&gt;</p>');
    expect('html' in merged && merged.html).toContain(`huvela ${RENDERER_VERSION}`);
    expect(renderTemplate({ title: 'T', body: '{{ person.name }}', values: {}, language: 'en' })).toEqual({ refused: 'merge_value_missing', at: 'person.name' });
  });

  it('renders different text for any change of the text or a value', () => {
    const base = renderText({ title: 'Code of conduct', text: 'Be kind.', language: 'pt-BR' });
    expect(renderText({ title: 'Code of conduct', text: 'Be kind!', language: 'pt-BR' })).not.toBe(base);
    expect(renderText({ title: 'Code of Conduct', text: 'Be kind.', language: 'pt-BR' })).not.toBe(base);
    const one = renderTemplate({ title: 'T', body: 'Hi {{ person.name }}', values: { 'person.name': 'Ana' }, language: 'en' });
    const two = renderTemplate({ title: 'T', body: 'Hi {{ person.name }}', values: { 'person.name': 'Ana.' }, language: 'en' });
    expect(one).not.toEqual(two);
    expect(escapeHtml('"\'&')).toBe('&quot;&#39;&amp;');
  });
});
