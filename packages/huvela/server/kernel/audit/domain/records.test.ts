import { describe, expect, it } from 'vitest';
import { Id } from '../../ids';
import { MAX_LOGGED_IDS, canonicalJson, checkAction, checkReason, checkSource, loggedClasses, shapeFields, shapeSubjects } from './records';

const id = (n: number) => Id.parse(`0190f2a0-0000-7000-8000-${String(n).padStart(12, '0')}`);

describe('an audit action', () => {
  it('is <module>.<entity>.<past tense>', () => {
    expect(checkAction('example.note.renamed')).toBe('example.note.renamed');
    expect(checkAction('custom-fields.value.set')).toBe('custom-fields.value.set');
    for (const bad of ['renamed', 'example.renamed', 'Example.note.renamed', 'example.note.', '']) {
      expect(() => checkAction(bad)).toThrow(TypeError);
    }
  });
});

describe('an Evidence source', () => {
  it('is <module>.<thing>', () => {
    expect(checkSource('documents.version')).toBe('documents.version');
    expect(() => checkSource('documents')).toThrow(TypeError);
  });
});

describe('a reason', () => {
  it('is trimmed, optional and bounded', () => {
    expect(checkReason(undefined)).toBeNull();
    expect(checkReason('   ')).toBeNull();
    expect(checkReason('  Correction requested by the employee ')).toBe('Correction requested by the employee');
    expect(() => checkReason('x'.repeat(2001))).toThrow(TypeError);
  });
});

describe('the fields of a change', () => {
  it('keep the values of fields of no sensitive class', () => {
    expect(shapeFields('example_note', [
      { name: 'title', classes: [], from: 'Old', to: 'New' },
      { name: 'social_name', classes: ['personal_identity'], to: 'Ana' },
      { name: 'number', classes: [] },
    ])).toEqual([{ name: 'title', from: 'Old', to: 'New' }, { name: 'social_name', to: 'Ana' }, { name: 'number' }]);
  });

  it('name a sensitive field without its values, and refuse its values', () => {
    expect(shapeFields('salary', [{ name: 'base_amount', classes: ['compensation'] }])).toEqual([{ name: 'base_amount' }]);
    expect(() => shapeFields('salary', [{ name: 'base_amount', classes: ['compensation'], to: '5000.00' }])).toThrow(/never holds values/);
    expect(() => shapeFields('sick_note', [{ name: 'cid', classes: ['employment', 'health_clinical'], from: null }])).toThrow(/health_clinical/);
  });

  it('refuse an empty change, a repeated field and a value that is not plain', () => {
    expect(() => shapeFields('t', [])).toThrow(TypeError);
    expect(() => shapeFields('t', [{ name: 'a', classes: [] }, { name: 'a', classes: [] }])).toThrow(/twice/);
    expect(() => shapeFields('t', [{ name: 'a', classes: [], to: { nested: true } }])).toThrow(/string, a finite number/);
    expect(() => shapeFields('t', [{ name: 'a', classes: [], to: Number.NaN }])).toThrow(TypeError);
  });
});

describe('the classes an access log records', () => {
  it('are the sensitive ones only, once each', () => {
    expect(loggedClasses(['directory', 'compensation', 'employment', 'compensation', 'health_clinical'])).toEqual(['compensation', 'health_clinical']);
    expect(loggedClasses(['directory', 'time'])).toEqual([]);
    expect(loggedClasses(['payroll_restricted', 'compensation_planning', 'candidate_pay', 'talent', 'development', 'internal_content', 'intranet_activity']))
      .toEqual(['payroll_restricted', 'compensation_planning', 'candidate_pay', 'talent']);
    expect(loggedClasses(['directory', 'compensation', 'directory'], { all: true })).toEqual(['directory', 'compensation']);
  });
});

describe('the subjects of an access-log entry', () => {
  it('are kept by id while there are few', () => {
    expect(shapeSubjects({ ids: [id(1), id(2), id(1)], personIds: [id(9)] }))
      .toEqual({ subjectIds: [id(1), id(2)], personIds: [id(9)], subjectCount: 2, query: null });
  });

  it('are counted, with the query that found them, when there are many', () => {
    const ids = Array.from({ length: MAX_LOGGED_IDS + 1 }, (_, n) => id(n));
    const query = { establishmentId: id(500), status: 'active' };
    expect(shapeSubjects({ ids, personIds: ids, query })).toEqual({ subjectIds: null, personIds: null, subjectCount: MAX_LOGGED_IDS + 1, query });
    expect(() => shapeSubjects({ ids })).toThrow(/with the query/);
  });
});

describe('canonical JSON', () => {
  it('does not depend on key order', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: null } })).toBe(canonicalJson({ a: { c: null, d: [2, { y: 2, z: 1 }] }, b: 1 }));
  });
});
