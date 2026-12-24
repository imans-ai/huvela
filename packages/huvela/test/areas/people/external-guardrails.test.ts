import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RELATIONSHIP_KINDS, resolveTraits } from '../../../server/areas/people/relationships/core/domain/traits';
import {
  CLASSIFICATION_QUESTIONS, DEFAULT_REVIEW_MONTHS, cleanAnswers, indicatorsPresent, nextReviewOn, reviewDue, unanswered,
} from '../../../server/areas/people/relationships/external/domain/classification';
import {
  REFUSED_WORDS, coordinatorRequired, externalPartyRule, isNonEmployeeKind, mayCoordinate, mayManageKind, numberingFor, optionalGroupsFor, refusedGroupsFor,
  supervisorAllowed, usesRefusedWord,
} from '../../../server/areas/people/relationships/external/domain/guardrails';
import { cleanPartyName, cleanRoles, foldPartyName, holdsOneOf } from '../../../server/areas/people/relationships/external/domain/parties';
import { LocalDate } from '../../../server/kernel/time';

const d = (text: string) => LocalDate.parse(text);

describe('the non-employee guardrails (ADR 0014 item 4)', () => {
  it('apply to contractors and external workers only', () => {
    expect(RELATIONSHIP_KINDS.filter(isNonEmployeeKind)).toEqual(['contractor', 'external_worker']);
  });

  it('never number a non-employee kind from the employee series, whatever the pack declares', () => {
    expect(numberingFor('contractor', 'series')).toBe('none');
    expect(numberingFor('external_worker', 'series')).toBe('none');
    expect(numberingFor('employee', 'series')).toBe('series');
    expect(numberingFor('intern', 'none')).toBe('none');
  });

  it('require an External Party for an external worker, and for other kinds only when the category does', () => {
    expect(externalPartyRule('external_worker', false)).toEqual({ required: true, roles: ['agency', 'provider'] });
    expect(externalPartyRule('contractor', false)).toEqual({ required: false, roles: ['contractor_company'] });
    expect(externalPartyRule('intern', true)).toEqual({ required: true, roles: ['school', 'agency'] });
    expect(externalPartyRule('employee', true)).toEqual({ required: true, roles: [] });
    expect(externalPartyRule('officer', false).required).toBe(false);
  });

  it('give a non-employee kind a Contract Coordinator instead of a Reporting Line', () => {
    expect(refusedGroupsFor('contractor')).toEqual(['reporting_line']);
    expect(refusedGroupsFor('external_worker')).toEqual(['reporting_line']);
    expect(refusedGroupsFor('employee')).toEqual([]);
    expect(coordinatorRequired('contractor')).toBe(true);
    expect(coordinatorRequired('intern')).toBe(false);
    expect(optionalGroupsFor('external_worker')).toEqual(['assignment']);
    expect(optionalGroupsFor('officer')).toEqual([]);
  });

  it('let only employment kinds coordinate, and only an intern name a supervisor', () => {
    expect(RELATIONSHIP_KINDS.filter(mayCoordinate)).toEqual(['employee', 'intern', 'officer']);
    expect(RELATIONSHIP_KINDS.filter(supervisorAllowed)).toEqual(['intern']);
  });

  it('keep a non-employee kind off payroll, leave accrual, performance and discipline, and never managing', () => {
    for (const kind of ['contractor', 'external_worker'] as const) {
      expect(mayManageKind(kind)).toBe(false);
      expect(resolveTraits(kind)).toEqual({
        onPayroll: false, countsAsHeadcount: false, tracksTime: false, accruesLeave: false, mayManage: false, performance: false, disciplinary: false,
      });
    }
    expect(mayManageKind('employee')).toBe(true);
    expect(mayManageKind('intern')).toBe(false);
  });

  it('recognise the words the copy of these kinds never uses, plurals included', () => {
    expect(usesRefusedWord('en', 'Hire a contractor')).toBe(true);
    expect(usesRefusedWord('en', 'Other employees')).toBe(true);
    expect(usesRefusedWord('en', 'The agency that employs the worker')).toBe(false);
    expect(usesRefusedWord('pt-br', 'Número de matrícula')).toBe(true);
    expect(usesRefusedWord('pt-br', 'Responsável pelo contrato')).toBe(false);
    expect(usesRefusedWord('es', 'Empleados de la agencia')).toBe(true);
  });
});

describe('the copy of the group', () => {
  /** Every value of a locale file, with its key. */
  function values(node: unknown, path: string[] = []): [string, string][] {
    if (typeof node === 'string') return [[path.join('.'), node]];
    if (node === null || typeof node !== 'object') return [];
    return Object.entries(node).flatMap(([key, item]) => values(item, [...path, key]));
  }

  for (const locale of Object.keys(REFUSED_WORDS) as (keyof typeof REFUSED_WORDS)[]) {
    it(`never says hire, employee or registration number (${locale})`, () => {
      const file = new URL(`../../../i18n/locales/${locale}/people-relationships-external.json`, import.meta.url);
      const copy = values(JSON.parse(readFileSync(file, 'utf8')));
      expect(copy.length).toBeGreaterThan(50);
      expect(copy.filter(([, text]) => usesRefusedWord(locale, text)).map(([key]) => key)).toEqual([]);
    });
  }
});

describe('External Parties', () => {
  it('clean names, roles and folded search text', () => {
    expect(cleanPartyName('  Quelinto   Serviços  ')).toBe('Quelinto Serviços');
    expect(cleanPartyName('   ')).toBeNull();
    expect(cleanPartyName('x'.repeat(201))).toBeNull();
    expect(cleanRoles(['school', 'nonsense', 'agency', 'school'])).toEqual(['agency', 'school']);
    expect(foldPartyName('Instituto Técnico  Aramiri')).toBe('instituto tecnico aramiri');
    expect(holdsOneOf(['agency'], ['agency', 'provider'])).toBe(true);
    expect(holdsOneOf(['school'], ['agency', 'provider'])).toBe(false);
    expect(holdsOneOf(['school'], [])).toBe(true);
  });
});

describe('the Classification Review', () => {
  it('keeps known questions and answers only, and reports the rest', () => {
    const { answers, refused } = cleanAnswers({
      cannot_be_substituted: { answer: 'yes', note: '  substitui-se  ' },
      works_continuously: { answer: 'maybe' },
      invented: { answer: 'no' },
    });
    expect(answers).toEqual({ cannot_be_substituted: { answer: 'yes', note: 'substitui-se' } });
    expect(refused).toEqual(['works_continuously', 'invented']);
  });

  it('counts indicators without concluding anything, and lists what is unanswered', () => {
    const all = Object.fromEntries(CLASSIFICATION_QUESTIONS.map(question => [question.code, { answer: 'yes' as const, note: null }]));
    expect(indicatorsPresent(all)).toBe(CLASSIFICATION_QUESTIONS.length);
    expect(unanswered(all)).toEqual([]);
    expect(unanswered({})).toHaveLength(CLASSIFICATION_QUESTIONS.length);
  });

  it('sets the next review a year ahead by default and never before the review', () => {
    expect(nextReviewOn(d('2026-03-10'), null)).toBe(LocalDate.addMonths(d('2026-03-10'), DEFAULT_REVIEW_MONTHS));
    expect(nextReviewOn(d('2026-03-10'), d('2026-09-01'))).toBe('2026-09-01');
    expect(nextReviewOn(d('2026-03-10'), d('2026-03-10'))).toBe('before_review');
  });

  it('is due with no review, with an open one, or near the next review date', () => {
    const today = d('2026-11-14');
    expect(reviewDue(null, today)).toBe(true);
    expect(reviewDue({ state: 'open', nextReviewOn: null }, today)).toBe(true);
    expect(reviewDue({ state: 'concluded', nextReviewOn: d('2026-12-01') }, today)).toBe(true);
    expect(reviewDue({ state: 'concluded', nextReviewOn: d('2027-06-01') }, today)).toBe(false);
  });
});
