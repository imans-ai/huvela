/**
 * The pure part of the import screens: issue copy keys, the mapping the form sends, and the CSV
 * files a user downloads (templates and row results), which must never run as formulas.
 */
import { describe, expect, it } from 'vitest';
import {
  type PreviewRow, RUN_STATES, type RunFileView, type SheetTemplate, csvDocument, csvLine, failureText, issueKey, jobStatusOf, remap, resultsCsv, safeCell,
  templateCsv, toBase64,
} from '../../app/kernel/import/forms';

const sheet: SheetTemplate = {
  code: 'test.contacts',
  module: 'test',
  labelKey: 'huvela.test.contacts',
  dependsOn: [],
  modes: ['initial_load'],
  matchKeys: ['code'],
  columns: [
    { code: 'code', headerKey: 'huvela.test.code', type: 'text', required: true, dataClass: null },
    { code: 'full_name', headerKey: 'huvela.test.full_name', type: 'text', required: true, dataClass: 'directory' },
  ],
};
const header = (key: string) => ({ 'huvela.test.code': 'Código', 'huvela.test.full_name': 'Nome, completo' })[key] ?? key;

describe('downloaded CSV', () => {
  it('neutralises formulas from customers\' files', () => {
    expect(safeCell('=HYPERLINK("http://x")')).toBe('\'=HYPERLINK("http://x")');
    expect(safeCell('+55 11')).toBe('\'+55 11');
    expect(safeCell('-2')).toBe('\'-2');
    expect(safeCell('@SUM(A1)')).toBe('\'@SUM(A1)');
    expect(safeCell('\tcmd')).toBe('\'\tcmd');
    expect(safeCell('Ana')).toBe('Ana');
    expect(safeCell(null)).toBe('');
    expect(safeCell(12)).toBe('12');
  });

  it('quotes cells that hold a comma, a quote or a line break', () => {
    expect(csvLine(['a,b', 'say "hi"', 'two\nlines', 'plain'])).toBe('"a,b","say ""hi""","two\nlines",plain');
    expect(csvLine(['=1+1,2'])).toBe('"\'=1+1,2"');
    expect(csvDocument([['a'], ['b']])).toBe('\uFEFFa\r\nb\r\n');
  });

  it('writes a template with localised headers and the stable codes', () => {
    expect(templateCsv(sheet, header)).toBe('\uFEFFCódigo [code],"Nome, completo [full_name]"\r\n');
  });

  it('writes the results of rows, with their issues and cells', () => {
    const rows: PreviewRow[] = [{
      position: 1,
      line: 2,
      fileName: 'test.contacts.csv',
      action: null,
      issues: [{ column: 'full_name', code: 'required', severity: 'error' }],
      values: { code: '=A1', full_name: null },
      changes: null,
      hidden: [],
    }];
    const text = resultsCsv({
      columns: sheet.columns,
      rows,
      header,
      labels: { line: 'Line', action: 'Action', issues: 'Issues' },
      action: action => action,
      issue: issue => `${issue.column}: ${issue.code}`,
    });
    expect(text).toBe('\uFEFFLine,Action,Issues,Código [code],"Nome, completo [full_name]"\r\n2,,full_name: required,\'=A1,\r\n');
  });
});

describe('screen helpers', () => {
  it('finds the copy of a kernel issue or the owner\'s', () => {
    expect(issueKey({ code: 'required' })).toBe('huvela.import.issues.required');
    expect(issueKey({ code: 'huvela.people.import.retention_past' })).toBe('huvela.people.import.retention_past');
  });

  it('changes one file\'s mapping and keeps the others', () => {
    const files: RunFileView[] = [
      { name: 'a.csv', sizeBytes: 1, encoding: 'utf-8', rowCount: 1, header: ['x', 'y'], sheet: 'test.contacts', columns: ['code', null], problems: [] },
      { name: 'b.csv', sizeBytes: 1, encoding: 'utf-8', rowCount: 1, header: ['z'], sheet: null, columns: [null], problems: [] },
    ];
    expect(remap(files, { file: 0, header: 1, column: 'full_name' })).toEqual([
      { sheet: 'test.contacts', columns: ['code', 'full_name'] },
      { sheet: null, columns: [null] },
    ]);
    expect(remap(files, { file: 1, sheet: 'test.contacts' })[1]).toEqual({ sheet: 'test.contacts', columns: [null] });
  });

  it('encodes bytes as base64', () => {
    expect(toBase64(new TextEncoder().encode('código'))).toBe(Buffer.from('código').toString('base64'));
  });

  it('shows a run as a job: waiting for a person, working, done, failed or undone', () => {
    expect(RUN_STATES.map(jobStatusOf)).toEqual(['queued', 'running', 'queued', 'running', 'done', 'failed', 'cancelled']);
  });
});

describe('a failed run', () => {
  const say = (key: string, params: Record<string, string | number> = {}) => `${key}:${JSON.stringify(params)}`;
  const failure = { stage: 'commit', code: 'domain_rule_violated', i18nKey: 'huvela.test.refused', params: { field: 'x' }, sheet: 'test.contacts', line: 3, fileName: 'test.contacts.csv' } as const;

  it('says the recorded reason, with the file and line when a row stopped it', () => {
    expect(failureText(failure, say)).toBe('huvela.import.run.failure_row:{"file":"test.contacts.csv","line":3,"reason":"huvela.test.refused:{\\"field\\":\\"x\\"}"}');
    expect(failureText({ ...failure, line: null }, say)).toBe('huvela.test.refused:{"field":"x"}');
  });
});
