/**
 * Server entry point of the `errors` kernel module: the one typed error family (ADR 0013).
 *
 * The module's only public surface (ADR 0010). It is a pure kernel module: it imports nothing
 * but `zod` and the other pure kernel modules, so domain code anywhere may use it.
 *
 * Throw `new HuvelaError(code, { params, details })`; the route wrapper turns it into an HTTP
 * response whose body is `error.toJSON()`, and the screens translate `i18nKey`.
 * Pass any other error through `loggable` before it reaches a log: it drops the values of a query.
 */
export { HuvelaError, ERROR_CODES, errorI18nKey } from './domain/huvela-error';
export type { HuvelaErrorBody, HuvelaErrorOptions, ErrorCode, ErrorParams } from './domain/huvela-error';
export { loggable, summaryOf } from './domain/loggable';
