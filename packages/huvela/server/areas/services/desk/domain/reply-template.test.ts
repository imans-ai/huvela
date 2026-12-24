import { describe, expect, it } from 'vitest';
import { checkTemplate, isTemplateProblem, renderTemplate } from './reply-template';

describe('Reply Templates', () => {
  it('cleans a template and refuses a field nobody fills', () => {
    expect(checkTemplate({ key: 'received', locale: 'pt-br', title: '  Pedido  recebido ', body: ' Olá, {person_name}. ' })).toEqual({
      key: 'received',
      locale: 'pt-br',
      title: 'Pedido recebido',
      body: 'Olá, {person_name}.',
      retired: false,
    });
    const rule = (input: Parameters<typeof checkTemplate>[0]) => {
      const checked = checkTemplate(input);
      return isTemplateProblem(checked) ? checked.rule : null;
    };
    expect(rule({ key: 'Received', locale: 'pt-br', title: 'X', body: 'Y' })).toBe('template_key');
    expect(rule({ key: 'received', locale: 'pt', title: 'X', body: 'Y' })).toBe('template_locale');
    expect(rule({ key: 'received', locale: 'en', title: ' ', body: 'Y' })).toBe('title_required');
    expect(rule({ key: 'received', locale: 'en', title: 'X', body: '' })).toBe('body_required');
    expect(rule({ key: 'received', locale: 'en', title: 'X', body: 'Your salary is {salary}' })).toBe('unknown_template_field');
    expect(rule({ key: 'received', locale: 'en', title: 'X', body: 'x'.repeat(5001) })).toBe('body_too_long');
  });

  it('fills the four fields and nothing else', () => {
    const values = { person_name: 'Ana', protocol: '2026/000042', service: 'Talk to HR', agent_name: 'Bruno' };
    expect(renderTemplate('Hello {person_name}, about {service} ({protocol}). {agent_name}', values)).toBe('Hello Ana, about Talk to HR (2026/000042). Bruno');
    expect(renderTemplate('Keep {braces} as typed', values)).toBe('Keep {braces} as typed');
  });
});
