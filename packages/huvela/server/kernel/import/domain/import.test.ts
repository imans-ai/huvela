import { describe, expect, it } from 'vitest';
import { type SheetColumn, forbiddenColumn, parseDate, parseDecimal, readCell, registrationProblem } from './columns';
import { CsvError, decodeText, detectDelimiter, parseCsv } from './csv';
import { cellsByColumn, guessSheet, mappingProblems, normaliseHeader, proposeMapping } from './mapping';
import { classifyRow, duplicateKeys, orderSheets, revertRefusal } from './plan';
import { SAMPLE_LENGTH, headerSamples, problemCounts } from './samples';

const encode = (text: string) => new TextEncoder().encode(text);
const limits = { maxRows: 100, maxColumns: 20 };
const isDataClass = (value: unknown) => ['directory', 'personal_identity'].includes(value as string);

describe('the CSV adapter', () => {
  it('reads UTF-8 with and without a byte-order mark', () => {
    const plain = parseCsv(encode('code,name\nA1,Ana\n'), limits);
    const withBom = parseCsv(new Uint8Array([0xEF, 0xBB, 0xBF, ...encode('code,name\nA1,Ana\n')]), limits);
    expect(plain).toMatchObject({ encoding: 'utf-8', delimiter: ',', decimalComma: false, header: ['code', 'name'] });
    expect(withBom.header).toEqual(['code', 'name']);
    expect(withBom.rows).toEqual([{ line: 2, cells: ['A1', 'Ana'] }]);
  });

  it('reads a semicolon file in Windows-1252 with comma decimals', () => {
    const bytes = new Uint8Array([...encode('código;salário\r\n'), ...encode('A1;1.234,56\r\n')]);
    // "ó" and "á" in Windows-1252, as a spreadsheet on a Portuguese desktop saves them.
    const latin = new Uint8Array([...encode('c'), 0xF3, ...encode('digo;sal'), 0xE1, ...encode('rio\r\nA1;1.234,56\r\n')]);
    expect(parseCsv(bytes, limits)).toMatchObject({ encoding: 'utf-8', delimiter: ';', decimalComma: true });
    const table = parseCsv(latin, limits);
    expect(table).toMatchObject({ encoding: 'windows-1252', header: ['código', 'salário'], rows: [{ line: 2, cells: ['A1', '1.234,56'] }] });
    expect(decodeText(latin).encoding).toBe('windows-1252');
  });

  it('keeps quoted delimiters, doubled quotes and line breaks, and skips blank lines', () => {
    const table = parseCsv(encode('code,note\n"A,1","said ""hi""\nthen left"\n\n"B",x\n'), limits);
    expect(table.rows).toEqual([
      { line: 2, cells: ['A,1', 'said "hi"\nthen left'] },
      { line: 5, cells: ['B', 'x'] },
    ]);
  });

  it('detects the delimiter from the header line only', () => {
    expect(detectDelimiter('a;b;c\n1,2,3,4,5')).toBe(';');
    expect(detectDelimiter('a\tb\n')).toBe('\t');
    expect(detectDelimiter('"a;b",c\n')).toBe(',');
  });

  it('refuses an empty file, an unterminated quote and too many rows or columns', () => {
    const reason = (text: string, custom = limits) => {
      try {
        parseCsv(encode(text), custom);
        return null;
      }
      catch (error) {
        return error instanceof CsvError ? error.reason : 'other';
      }
    };
    expect(reason('\n\n')).toBe('empty');
    expect(reason('a,b\n"x,y\n')).toBe('unterminated_quote');
    expect(reason('a\n1\n2\n3\n', { maxRows: 2, maxColumns: 5 })).toBe('too_many_rows');
    expect(reason('a\n1\n2\n', { maxRows: 2, maxColumns: 5 })).toBeNull();
    expect(reason('a,b,c\n', { maxRows: 2, maxColumns: 2 })).toBe('too_many_columns');
  });
});

describe('cells by column type', () => {
  const column = (type: SheetColumn['type'], extra: Partial<SheetColumn> = {}): SheetColumn => ({ code: 'c', type, dataClass: null, headerKey: 'huvela.x.c', ...extra });

  it('reads decimals in either convention as exact text', () => {
    expect(parseDecimal('1.234,56', true)).toBe('1234.56');
    expect(parseDecimal('1234,5', true)).toBe('1234.5');
    expect(parseDecimal('1,234.56', false)).toBe('1234.56');
    expect(parseDecimal('-007', false)).toBe('-7');
    expect(parseDecimal('1,5', false)).toBeNull();
    expect(parseDecimal('12a', true)).toBeNull();
  });

  it('reads dates as ISO or day first, refusing impossible ones', () => {
    expect(parseDate('2026-11-14')).toBe('2026-11-14');
    expect(parseDate('14/11/2026')).toBe('2026-11-14');
    expect(parseDate('3/2/2026')).toBe('2026-02-03');
    expect(parseDate('31/02/2026')).toBeNull();
    expect(parseDate('11-14-2026')).toBeNull();
  });

  it('turns each type into a value or an issue that names the column', () => {
    expect(readCell(column('integer'), '1.200', true)).toEqual({ value: 1200 });
    expect(readCell(column('integer'), '1,5', true)).toEqual({ issue: { column: 'c', code: 'invalid_integer', severity: 'error' } });
    expect(readCell(column('boolean'), 'Sim', false)).toEqual({ value: true });
    expect(readCell(column('boolean'), 'perhaps', false)).toMatchObject({ issue: { code: 'invalid_boolean' } });
    expect(readCell(column('option', { options: ['office', 'remote'] }), 'REMOTE', false)).toEqual({ value: 'remote' });
    expect(readCell(column('option', { options: ['office'] }), 'moon', false)).toMatchObject({ issue: { code: 'unknown_option' } });
    expect(readCell(column('text', { maxLength: 3 }), 'abcd', false)).toMatchObject({ issue: { code: 'too_long', params: { max: 3 } } });
    expect(readCell(column('text', { required: true }), '  ', false)).toMatchObject({ issue: { code: 'required' } });
    expect(readCell(column('text'), '', false)).toEqual({ value: null });
  });
});

describe('a sheet registration', () => {
  const sheet = (columns: SheetColumn[], extra: Partial<{ matchKeys: string[]; dependsOn: string[]; code: string }> = {}) => ({
    code: 'demo.people',
    labelKey: 'huvela.demo.sheet',
    columns,
    matchKeys: ['code'],
    ...extra,
  });
  const code: SheetColumn = { code: 'code', type: 'text', dataClass: null, required: true, headerKey: 'huvela.demo.code' };

  it('is accepted when its columns, keys and dependencies are well formed', () => {
    expect(registrationProblem(sheet([code, { code: 'name', type: 'text', dataClass: 'directory', headerKey: 'huvela.demo.name' }]), isDataClass)).toBeNull();
  });

  it('refuses a password or a Host User column', () => {
    expect(forbiddenColumn('password')).toBe(true);
    expect(forbiddenColumn('initial_password')).toBe(true);
    expect(forbiddenColumn('host_user_id')).toBe(true);
    expect(forbiddenColumn('senha')).toBe(true);
    expect(forbiddenColumn('passport_number')).toBe(false);
    expect(registrationProblem(sheet([code, { code: 'password', type: 'text', dataClass: null, headerKey: 'huvela.demo.p' }]), isDataClass)).toMatch(/never importable/);
    expect(registrationProblem(sheet([code, { code: 'host_user', type: 'text', dataClass: null, headerKey: 'huvela.demo.u' }]), isDataClass)).toMatch(/never importable/);
  });

  it('refuses bad codes, keys, classes and self-dependencies', () => {
    expect(registrationProblem(sheet([code], { code: 'people' }), isDataClass)).toMatch(/<module>\.<name>/);
    expect(registrationProblem(sheet([code], { matchKeys: ['missing'] }), isDataClass)).toMatch(/not one of its columns/);
    expect(registrationProblem(sheet([{ ...code, required: false }]), isDataClass)).toMatch(/required column/);
    expect(registrationProblem(sheet([code, { ...code }]), isDataClass)).toMatch(/twice/);
    expect(registrationProblem(sheet([code, { code: 'x', type: 'text', dataClass: 'health_clinical', headerKey: 'huvela.demo.x' }]), isDataClass)).toMatch(/Data Class/);
    expect(registrationProblem(sheet([code], { dependsOn: ['demo.people'] }), isDataClass)).toMatch(/itself/);
  });
});

describe('column mapping', () => {
  const columns = [{ code: 'code', required: true }, { code: 'full_name', required: true }, { code: 'city' }];

  it('maps by stable code first, bracketed or bare', () => {
    expect(proposeMapping(['Código [code]', 'full_name', 'Notes'], columns)).toEqual(['code', 'full_name', null]);
  });

  it('then maps by the localised header, without case or accents', () => {
    expect(proposeMapping(['CÓDIGO', 'Nome completo', 'cidade'], columns, { code: 'Código', full_name: 'Nome Completo', city: 'Cidade' }))
      .toEqual(['code', 'full_name', 'city']);
    expect(normaliseHeader('  Nome_Completo ')).toBe('nome completo');
  });

  it('never maps one column twice, and reports what a mapping lacks', () => {
    expect(proposeMapping(['code', 'Code'], columns)).toEqual(['code', null]);
    expect(mappingProblems(['code', 'code', 'mystery'], columns)).toEqual([
      { code: 'mapped_twice', column: 'code' },
      { code: 'unknown_column', column: 'mystery' },
      { code: 'required_unmapped', column: 'full_name' },
    ]);
    expect(cellsByColumn(['code', null, 'city'], ['A1', 'ignored', ''])).toEqual({ code: 'A1', city: null });
  });

  it('guesses the sheet from the file name, else from the headers', () => {
    const sheets = [{ code: 'demo.people', columns }, { code: 'demo.places', columns: [{ code: 'place', required: true }] }];
    expect(guessSheet('demo.places.csv', ['x'], sheets)).toBe('demo.places');
    expect(guessSheet('upload.csv', ['code', 'full_name'], sheets)).toBe('demo.people');
    expect(guessSheet('upload.csv', ['nothing'], sheets)).toBeNull();
  });
});

describe('planning', () => {
  it('orders sheets by dependency, waiting only for sheets in the run', () => {
    expect(orderSheets([
      { code: 'people.persons', dependsOn: ['org.units', 'structure.legal_entities'] },
      { code: 'org.units', dependsOn: ['structure.legal_entities'] },
      { code: 'structure.legal_entities' },
    ])).toEqual({ order: ['structure.legal_entities', 'org.units', 'people.persons'] });
    expect(orderSheets([{ code: 'org.units', dependsOn: ['structure.legal_entities'] }])).toEqual({ order: ['org.units'] });
  });

  it('reports a cycle between sheets', () => {
    expect(orderSheets([
      { code: 'a.one', dependsOn: ['a.two'] },
      { code: 'a.two', dependsOn: ['a.three'] },
      { code: 'a.three', dependsOn: ['a.one'] },
    ])).toEqual({ cycle: ['a.one', 'a.two', 'a.three', 'a.one'] });
  });

  it('classifies a row as create, update or unchanged by its match key', () => {
    const existing = [{ ref: 'r1', values: { code: 'A1', name: 'Lisbon hub', city: 'Lisbon' } }];
    const base = { matchKeys: ['code'], columns: ['code', 'name', 'city'], existing };
    expect(classifyRow({ ...base, values: { code: 'B2', name: 'New', city: null } })).toEqual({ action: 'create' });
    expect(classifyRow({ ...base, values: { code: ' a1 ', name: 'Lisbon hub', city: null } })).toEqual({ action: 'unchanged', existing: existing[0] });
    expect(classifyRow({ ...base, values: { code: 'A1', name: 'Lisbon desk', city: 'Lisbon' } })).toEqual({
      action: 'update',
      existing: existing[0],
      changes: [{ column: 'name', from: 'Lisbon hub', to: 'Lisbon desk' }],
    });
  });

  it('finds rows that repeat a match key', () => {
    const rows = [
      { rowNumber: 2, values: { code: 'A1' } },
      { rowNumber: 3, values: { code: 'a1' } },
      { rowNumber: 4, values: { code: null } },
      { rowNumber: 5, values: { code: null } },
    ];
    expect([...duplicateKeys(['code'], rows)]).toEqual([[3, 2]]);
  });

  it('allows a revert only of a committed run that created records its sheets can undo', () => {
    const base = { state: 'committed', updated: 0, createdSheets: ['demo.places'], undoable: () => true };
    expect(revertRefusal(base)).toBeNull();
    expect(revertRefusal({ ...base, state: 'validated' })).toBe('not_committed');
    expect(revertRefusal({ ...base, state: 'reverted' })).toBe('not_committed');
    expect(revertRefusal({ ...base, updated: 1 })).toBe('updated_records');
    expect(revertRefusal({ ...base, undoable: () => false })).toBe('not_revertible');
    expect(revertRefusal({ ...base, createdSheets: [], undoable: () => false })).toBeNull();
  });
});

describe('samples and problem counts', () => {
  it('cuts a long sample and skips blank cells', () => {
    const long = 'x'.repeat(SAMPLE_LENGTH + 10);
    const samples = headerSamples({
      header: ['code'],
      mapping: ['code'],
      columns: [{ code: 'code', dataClass: null }],
      rows: [{ cells: ['  '] }, { cells: [long] }],
      uploader: false,
    });
    expect(samples).toEqual([{ values: [`${'x'.repeat(SAMPLE_LENGTH - 1)}…`], withheld: null }]);
  });

  it('counts a row once per code, and an error once any row carries it as one', () => {
    expect(problemCounts([
      { issues: [{ column: 'a', code: 'too_long', severity: 'warning' }, { column: 'b', code: 'too_long', severity: 'warning' }] },
      { issues: [{ column: 'a', code: 'too_long', severity: 'error' }, { column: null, code: 'duplicate_key', severity: 'error' }] },
    ])).toEqual([
      { code: 'too_long', severity: 'error', count: 2 },
      { code: 'duplicate_key', severity: 'error', count: 1 },
    ]);
  });
});
