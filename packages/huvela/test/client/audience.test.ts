import { describe, expect, it } from 'vitest';
import {
  type AudienceDescription, type AudienceDraft, criterionText, definitionOf, draftAddressesAnyone, draftOf, emptyDraft, newCriterion, previewRows, valueSource,
} from '../../app/kernel/audience/builder';

/**
 * The pure part of the Audience picker and summary: the definition a draft sends (incomplete
 * criteria left out, never read as "everyone"), a draft from a stored version, the words of a
 * criterion and the preview's rows.
 */
const translate = (key: string) => `t:${key}`;

describe('the definition of a draft', () => {
  it('leaves out incomplete criteria and a group they leave empty, and keeps an empty group as everyone', () => {
    const draft: AudienceDraft = {
      groups: [
        [{ kind: 'establishment', values: ['manaus'], descendants: true }, newCriterion('job')],
        [newCriterion('legal_entity')],
        [newCriterion('manages_people')],
        [],
      ],
      persons: [{ personId: 'p1', name: 'Ana' }],
      exclusions: { groups: [[{ kind: 'unit', values: ['u1'], descendants: false }]], persons: [{ personId: 'p2', name: null }] },
    };
    expect(definitionOf(draft)).toEqual({
      groups: [[{ kind: 'establishment', values: ['manaus'] }], [{ kind: 'manages_people' }], []],
      persons: ['p1'],
      exclusions: { groups: [[{ kind: 'unit', values: ['u1'], descendants: false }]], persons: ['p2'] },
    });
  });

  it('addresses nobody until a criterion is complete or a Person is named', () => {
    const draft = emptyDraft();
    expect(draftAddressesAnyone(draft)).toBe(false);
    draft.groups[0]![0]!.values.push('le-1');
    expect(draftAddressesAnyone(draft)).toBe(true);
    expect(draftAddressesAnyone({ ...emptyDraft(), groups: [], persons: [{ personId: 'p', name: 'Ana' }] })).toBe(true);
  });

  it('starts a draft from a stored version', () => {
    const description: AudienceDescription = {
      audienceId: 'a', version: 'v', number: 2, name: 'Fábrica Manaus', superseded: false, hash: 'h',
      groups: [[{ kind: 'unit', values: ['u1'], descendants: false }, { kind: 'manages_people' }]],
      persons: [{ personId: 'p1', name: 'Ana' }],
      exclusions: { groups: [], persons: [] },
    };
    const draft = draftOf(description);
    expect(draft.groups[0]).toEqual([{ kind: 'unit', values: ['u1'], descendants: false }, { kind: 'manages_people', values: [], descendants: true }]);
    expect(definitionOf(draft).groups).toEqual(description.groups);
  });
});

describe('the words of a criterion', () => {
  it('names records by their labels, fixed values by copy, codes as typed and an unseen record as unknown', () => {
    const labels = { establishment: new Map([['manaus', 'Fábrica Manaus']]) };
    const options = { labels, t: translate, unknownLabel: 'unknown' };
    expect(criterionText({ kind: 'establishment', values: ['manaus', 'other'] }, options)).toEqual({ kind: 't:huvela.audience.criteria.establishment', values: ['Fábrica Manaus', 'unknown'] });
    expect(criterionText({ kind: 'tenure', values: ['years_1_to_3'] }, options).values).toEqual(['t:huvela.audience.values.tenure.years_1_to_3']);
    expect(criterionText({ kind: 'worker_category', values: ['101'] }, options).values).toEqual(['101']);
    expect(criterionText({ kind: 'manages_people' }, options)).toEqual({ kind: 't:huvela.audience.criteria.manages_people', values: [] });
    expect(valueSource('unit')).toBe('unit');
    expect(valueSource('relationship_kind')).toBe('fixed');
  });
});

describe('the preview rows', () => {
  it('label each cell, keep hidden cells without a number and sort by label', () => {
    const rows = previewRows({
      on: '2026-11-14', total: 15, by: 'legal_entity', minimum: 5, names: [], moreNames: 0, outsideCover: 15,
      cells: [{ key: 'b', count: 7, hidden: null }, { key: 'a', count: null, hidden: 'fewer_than_minimum' }, { key: 'unknown', count: null, hidden: 'complementary' }],
    }, { labels: { legal_entity: new Map([['a', 'Alfa'], ['b', 'Beta']]) }, unknownLabel: 'Not known', locale: 'en' });
    expect(rows.map(row => [row.label, row.count, row.hidden])).toEqual([['Alfa', null, 'fewer_than_minimum'], ['Beta', 7, null], ['Not known', null, 'complementary']]);
  });
});
