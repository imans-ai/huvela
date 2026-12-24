import { inspect } from 'node:util';
import { DrizzleQueryError } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { loggable, summaryOf } from '../../server/kernel/errors';

const refusal = () => Object.assign(new Error('invalid input syntax for type integer: "secret-answer"'), {
  code: '23505', constraint: 'answer_pkey', table: 'answer', detail: 'Key (value)=(secret-answer) already exists.',
});

describe('loggable', () => {
  it('drops the values of a failed query, and keeps the SQL, the code and the frames', () => {
    const error = new DrizzleQueryError('insert into "huvela"."answer" values ($1)', ['secret-answer'], refusal());
    const text = inspect(loggable(error), { depth: null });
    expect(text).not.toContain('secret-answer');
    expect(text).toContain('insert into');
    expect(text).toContain('23505');
    expect(text).toContain('answer_pkey');
    expect(text).toContain('loggable.test.ts');
  });

  it('drops them from the cause of another error too', () => {
    const text = inspect(loggable(new Error('Could not save', { cause: refusal() })), { depth: null });
    expect(text).toContain('Could not save');
    expect(text).not.toContain('secret-answer');
  });

  it('leaves any other error as it is', () => {
    const error = new Error('A bug', { cause: new Error('Its reason') });
    expect(loggable(error)).toBe(error);
    expect(loggable('text')).toBe('text');
  });
});

describe('summaryOf', () => {
  it('names the database code and constraint, never the values', () => {
    const cause = Object.assign(new Error('invalid input syntax: "12345.67"'), { code: '23505', constraint: 'salary_unique' });
    const failed = Object.assign(new Error('Failed query: insert params: 12345.67', { cause }), { query: 'insert' });
    expect(summaryOf(failed)).toBe('Error: A query failed (cause: Error: The database refused a statement (23505, salary_unique))');
  });

  it('keeps the message of any other error and its cause', () => {
    expect(summaryOf(new Error('late', { cause: new Error('timeout') }))).toBe('Error: late (cause: Error: timeout)');
  });
});
