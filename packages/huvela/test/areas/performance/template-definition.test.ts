/**
 * Review Template definitions and generated forms (ADR 0100): the publication rules, one form per
 * Relation with the competencies of the pinned profile, comment items asked at or below a point,
 * "not applicable", and one key per form shape.
 */
import { describe, expect, it } from 'vitest';
import { type FormCompetency, type TemplateDefinition, formItems, parseDefinition, publicationProblems } from '../../../server/areas/performance/templates/domain/definition';
import { scaleProblems } from '../../../server/areas/performance/templates/domain/scale';
import { buildForm } from '../../../server/areas/performance/templates/form';

const en = (text: string) => ({ en: text });
const SCALE = '0190a000-0000-7000-8000-000000000001';

const definition = (extra: Partial<TemplateDefinition> = {}): TemplateDefinition => ({
  relations: ['self', 'manager'],
  releaseMode: 'manager_within_window',
  conclusionApproval: false,
  ratingScaleId: SCALE,
  sections: [
    {
      id: 'results',
      instrument: 'questions',
      title: en('Results'),
      weight: 2,
      computable: true,
      answeredBy: { self: 0, manager: 1 },
      scale: { points: [1, 2, 3, 4].map(point => ({ label: en(`P${point}`), anchor: en(`Anchor ${point}`) })) },
      items: [
        { id: 'delivery', kind: 'rating', text: en('Delivers'), allowNotApplicable: true, commentAtOrBelow: 2 },
        { id: 'notes', kind: 'comment', text: en('Notes') },
      ],
    },
    { id: 'skills', instrument: 'competencies', title: en('Competencies'), weight: 1, answeredBy: { self: 0, manager: 1 }, allowNotApplicable: true },
    { id: 'overall', instrument: 'overall', title: en('Overall') },
  ],
  ...extra,
});

const competency: FormCompetency = {
  competencyId: 'c1',
  code: 'COMM',
  versionId: 'v1',
  scaleVersionId: 's1',
  expectedLevel: 3,
  name: en('Communication'),
  description: en('Speaks clearly'),
  levels: [1, 2, 3, 4, 5].map(level => ({ level, name: en(`L${level}`), anchor: en(`A${level}`) })),
};

describe('publication rules', () => {
  it('accepts a complete definition', () => {
    expect(publicationProblems(definition())).toEqual([]);
  });

  it('asks for a Rating Scale exactly when there is an overall section, and one overall at most', () => {
    expect(publicationProblems(definition({ ratingScaleId: null })).map(problem => problem.message)).toContain('rating_scale_required');
    const developmentOnly = definition({ sections: definition().sections.filter(entry => entry.instrument !== 'overall') });
    expect(publicationProblems(developmentOnly).map(problem => problem.message)).toContain('rating_scale_without_overall');
    expect(publicationProblems({ ...developmentOnly, ratingScaleId: null })).toEqual([]);
    const twice = definition({ sections: [...definition().sections, { id: 'again', instrument: 'overall', title: en('Again') }] });
    expect(publicationProblems(twice).map(problem => problem.message)).toContain('one_overall');
  });

  it('refuses a section answered by a Relation not in use, and a manager-less template', () => {
    const problems = publicationProblems(definition({ relations: ['self'] })).map(problem => problem.message);
    expect(problems).toContain('manager_relation_required');
    expect(problems).toContain('relation_not_in_use');
  });

  it('refuses a comment threshold outside the scale', () => {
    const base = definition();
    const results = base.sections[0]!;
    if (results.instrument !== 'questions') throw new Error('fixture');
    const broken = definition({ sections: [{ ...results, items: [{ id: 'delivery', kind: 'rating', text: en('Delivers'), commentAtOrBelow: 9 }] }, ...base.sections.slice(1)] });
    expect(publicationProblems(broken).map(problem => problem.message)).toContain('comment_point_outside_scale');
  });

  it('parses the shape and names what is wrong', () => {
    expect(parseDefinition(definition()).ok).toBe(true);
    const bad = parseDefinition({ ...definition(), sections: [{ id: 'Bad Id', instrument: 'overall', title: en('x') }] });
    expect(bad.ok).toBe(false);
  });
});

describe('buildForm', () => {
  it('builds the manager form with the competencies of the profile, anchors and a comment asked at or below a point', () => {
    const built = buildForm({ definition: definition(), relation: 'manager', title: en('Annual'), competencies: [competency] })!;
    const items = formItems(built.form);
    expect(items.map(entry => entry.id)).toEqual(['results__delivery', 'results__notes', 'skills__k1']);
    expect(items[0]).toMatchObject({ allowNotApplicable: true, required: true, comment: { itemId: 'results__delivery__c', atOrBelow: 2 } });
    expect(items[0]?.points[0]).toEqual({ value: 1, label: en('P1'), anchor: en('Anchor 1') });
    expect(items[2]).toMatchObject({ competency: { versionId: 'v1', expectedLevel: 3 }, text: en('Communication') });
    const questionnaireIds = built.questionnaire.items.map(entry => entry.id);
    expect(questionnaireIds).toEqual(['results__h', 'results__delivery', 'results__delivery__c', 'results__notes', 'skills__h', 'skills__k1']);
    expect(built.questionnaire.key).toMatch(/^performance\.form_[0-9a-f]{32}$/);
  });

  it('gives the same shape the same key, and another profile another one', () => {
    const one = buildForm({ definition: definition(), relation: 'self', title: en('Annual'), competencies: [competency] })!;
    const again = buildForm({ definition: definition(), relation: 'self', title: en('Annual'), competencies: [competency] })!;
    const other = buildForm({ definition: definition(), relation: 'self', title: en('Annual'), competencies: [{ ...competency, expectedLevel: 4 }] })!;
    expect(again.hash).toBe(one.hash);
    expect(other.hash).not.toBe(one.hash);
  });

  it('leaves out a competencies section with no competency, and a Relation that answers nothing', () => {
    const built = buildForm({ definition: definition(), relation: 'manager', title: en('Annual'), competencies: [] })!;
    expect(built.form.sections.map(entry => entry.id)).toEqual(['results']);
    const noSelf = definition({ relations: ['manager'], sections: definition().sections.map(entry => (entry.instrument === 'overall' ? entry : { ...entry, answeredBy: { manager: 1 } })) });
    expect(buildForm({ definition: noSelf, relation: 'self', title: en('Annual'), competencies: [competency] })).toBeNull();
  });
});

describe('Rating Scale labels', () => {
  it('start at zero and climb', () => {
    expect(scaleProblems([{ code: 'a', name: en('A'), from: '0' }, { code: 'b', name: en('B'), from: '50' }])).toEqual([]);
    expect(scaleProblems([{ code: 'a', name: en('A'), from: '10' }, { code: 'b', name: en('B'), from: '5' }])).toEqual(['first_label_from_zero', 'cut_offs_ascending']);
    expect(scaleProblems([{ code: 'a', name: en('A'), from: '0' }])).toEqual(['label_count']);
  });
});
