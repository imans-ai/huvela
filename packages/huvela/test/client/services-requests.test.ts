import { describe, expect, it } from 'vitest';
import { deskEditorState, deskInputOf, serviceEditorState, termsOf } from '../../app/areas/services/desk/editor';
import { answerText, answersOf, dataLocaleOf, formState, localized, missingAnswers } from '../../app/areas/services/requests/form';
import { deskServiceName } from '../../app/areas/services/requests/labels';
import type { FormItem } from '../../app/areas/services/requests/types';

const FORM: FormItem[] = [
  { id: 'details', type: 'text', text: { 'pt-br': 'O que aconteceu?', 'en': 'What happened?' } },
  { id: 'topic', type: 'single_choice', text: { 'pt-br': 'Assunto' }, options: [{ id: 'salary', text: { 'pt-br': 'Salário', 'en': 'Salary' } }, { id: 'other', text: { 'pt-br': 'Outro' } }] },
  { id: 'days', type: 'multi_choice', text: { 'pt-br': 'Dias' }, required: false, options: [{ id: 'mon', text: { 'pt-br': 'Segunda' } }, { id: 'tue', text: { 'pt-br': 'Terça' } }] },
];

describe('a Desk Service form on the client', () => {
  it('reads texts in the reader’s data locale, falling back to another', () => {
    expect(dataLocaleOf('pt-BR')).toBe('pt-br');
    expect(dataLocaleOf('es')).toBe('es');
    expect(dataLocaleOf('en-GB')).toBe('en');
    expect(localized({ 'pt-br': 'Assunto' }, 'en')).toBe('Assunto');
    expect(localized({ 'pt-br': 'Assunto', 'en': 'Topic' }, 'en')).toBe('Topic');
    expect(localized(undefined, 'en')).toBe('');
    expect(deskServiceName({}, 'en', key => key)).toBe('huvela.services.desk.service.label');
  });

  it('starts from a draft, sends only what was answered and names the required items left', () => {
    const state = formState(FORM, { topic: 'salary' });
    expect(state).toEqual({ details: '', topic: 'salary', days: [] });
    expect(missingAnswers(FORM, state)).toEqual(['details']);
    state.details = '  Faltou a hora extra ';
    expect(answersOf(FORM, state)).toEqual({ details: 'Faltou a hora extra', topic: 'salary' });
    expect(missingAnswers(FORM, state)).toEqual([]);
  });

  it('shows an answer as the reader reads it', () => {
    const options = FORM[1]!.options!;
    expect(answerText({ answer: 'salary', options }, 'en')).toBe('Salary');
    expect(answerText({ answer: ['mon', 'tue'], options: FORM[2]!.options! }, 'pt-br')).toBe('Segunda, Terça');
    expect(answerText({ answer: 'Texto livre', options: [] }, 'pt-br')).toBe('Texto livre');
    expect(answerText({ answer: null, options: [] }, 'pt-br')).toBeNull();
  });
});

describe('the settings editors', () => {
  it('keep a question’s other locales and its option codes by position', () => {
    const service = {
      key: 'services.pay', state: 'published' as const, retirable: true, labels: { 'pt-br': 'Pagamento' }, summaries: {}, keywords: {}, category: 'pay', deskKey: 'payroll',
      order: null, featured: false, draft: null, version: 3,
      current: { number: 1, terms: { form: FORM, dataClass: 'payroll_financial', restricted: false, openers: ['self'] as const, subjectSees: true, managerSees: 'none' as const, approval: 'none' as const, stages: ['worker'] as const } },
    };
    const state = serviceEditorState(service, 'en');
    expect(state.code).toBe('pay');
    expect(state.questions[0]).toMatchObject({ id: 'details', text: 'What happened?', others: { 'pt-br': 'O que aconteceu?' } });
    state.questions[1]!.options = 'Salary\nBonus\nOther';
    const terms = termsOf(state, 'en') as { form: { id: string; text: Record<string, string>; options?: { id: string; text: Record<string, string> }[] }[]; dataClass: string };
    expect(terms.dataClass).toBe('payroll_financial');
    expect(terms.form[0]!.text).toEqual({ 'pt-br': 'O que aconteceu?', 'en': 'What happened?' });
    expect(terms.form[1]!.options!.map(option => option.id)).toEqual(['salary', 'other', 'option_3']);
    expect(terms.form[1]!.options![0]!.text).toEqual({ 'pt-br': 'Salário', 'en': 'Salary' });
  });

  it('sends a Desk with or without a member list', () => {
    const state = deskEditorState(null);
    state.name = 'Central';
    state.profiles = 'hr_generalist\n payroll_analyst ,';
    expect(deskInputOf(state)).toEqual({ name: 'Central', profiles: ['hr_generalist', 'payroll_analyst'], members: null, leads: [], fallback: false });
    state.narrow = true;
    state.members = [{ personId: 'p1', name: 'Ana' }];
    expect(deskInputOf(state)).toMatchObject({ members: ['p1'] });
  });
});
