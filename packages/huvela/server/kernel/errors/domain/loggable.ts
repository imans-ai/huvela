import { HuvelaError } from './huvela-error';

/**
 * An error in the form the server log may hold. A failed query carries the values it was sent, in its
 * message and in PostgreSQL's `detail`: salaries, health data, the answers of an anonymous survey.
 * None of them may reach a log. The SQL text, the error code, the constraint and the stack stay, which
 * is what support needs.
 */
export function loggable(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  const source = error as Error & { query?: unknown; code?: unknown; constraint?: unknown; table?: unknown; column?: unknown };
  const failedQuery = typeof source.query === 'string';
  const fromDatabase = typeof source.code === 'string' && /^[0-9A-Z]{5}$/.test(source.code);
  if (!failedQuery && !fromDatabase) {
    if (error.cause === undefined) return error;
    const cause = loggable(error.cause);
    if (cause === error.cause) return error;
    return { name: error.name, message: error.message, stack: error.stack, cause };
  }
  const known = (value: unknown) => (typeof value === 'string' ? value : undefined);
  return {
    name: error.name,
    message: failedQuery ? 'A query failed' : 'The database refused a statement',
    query: known(source.query),
    code: known(source.code),
    constraint: known(source.constraint),
    table: known(source.table),
    column: known(source.column),
    // The first lines of a stack repeat the message: only the frames are kept.
    stack: error.stack?.split('\n').filter(line => /^\s+at /.test(line)).join('\n'),
    cause: error.cause === undefined ? undefined : loggable(error.cause),
  };
}

/**
 * One line saying what went wrong, for a stored `last_error`: the error and its cause, under the same
 * rule as `loggable`. A database error is its code and constraint, never its message.
 */
export function summaryOf(error: unknown): string {
  const describe = (value: unknown): string => {
    if (HuvelaError.is(value)) return `HuvelaError ${value.code}: ${value.message}`;
    if (!(value instanceof Error)) return String(value);
    const safe = loggable(value) as { name: string; message: string; code?: unknown; constraint?: unknown };
    const facts = safe === value ? [] : [safe.code, safe.constraint].filter(fact => typeof fact === 'string');
    return `${safe.name}: ${safe.message}${facts.length > 0 ? ` (${facts.join(', ')})` : ''}`;
  };
  const cause = error instanceof Error && error.cause !== undefined ? ` (cause: ${describe(error.cause)})` : '';
  return `${describe(error)}${cause}`;
}
