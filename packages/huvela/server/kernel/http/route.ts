/**
 * The route wrapper (ADR 0010): the one way a request becomes an operation. A route file under
 * `server/api/huvela/ui/` is one call:
 *
 * ```ts
 * export default defineHuvelaRoute({
 *   permission: 'huvela.structure.manage',
 *   input: z.object({ id: Id.schema, name: z.string().min(1) }),
 *   operation: structure.renameEstablishment,
 * });
 * ```
 *
 * For every request it checks the Host Permission, assembles and validates the input, builds the
 * request context, runs the operation and maps a typed error to its HTTP status, with
 * `error.toJSON()` as the body.
 *
 * - Input is the query string (GET, HEAD, DELETE) or the JSON body (POST, PUT, PATCH), merged
 *   with the route parameters, which win. Query values are strings: use `z.coerce` for numbers.
 * - A command reads two headers: `Idempotency-Key` and `If-Match` (the version the screen last
 *   read, as `3` or `"3"`).
 * - Every response carries `X-Correlation-Id`; a well-formed one sent by the caller is kept.
 * - The context carries where the request came from (`origin`: address and user agent).
 * - A result of `undefined` answers 204; otherwise `status` (default 200) with the result as JSON.
 */
import type { PermissionCode } from '@imans/app-kit';
import { getHostContext, getMachineCredential } from '@imans/app-kit/server';
import {
  type EventHandler, type H3Event, defineEventHandler, getQuery, getRequestHeader, getRequestIP, getRouterParams, isError, readBody,
  setResponseHeader, setResponseStatus,
} from 'h3';
import type { z } from 'zod';
import { HuvelaError, type HuvelaErrorBody, type ErrorCode, loggable } from '../errors';
import type { Clock } from '../time';
import { type Context, type Provision, type RequestOrigin, correlationIdFrom, createContext, withPermissionCheck } from './context';
import { demoEnabled } from './demo-mode';
import type { Command, CommandOptions, Query } from './operations';

/** The `permission` of a route that any signed-in session may call (the health check). */
export const ANY_SESSION = 'any-session';

export interface HuvelaRoute<I, O> {
  /** The Host Permission the route requires; it must be declared in the Manifest (checked in CI). */
  readonly permission: PermissionCode | typeof ANY_SESSION;
  /** A demo control is available only to real, authorized Host Users, even while acting as a persona. */
  readonly demoOnly?: boolean;
  /** Schema of the operation's input. The Organization is never part of it. */
  readonly input: z.ZodType<I>;
  /** A command or query of a module's entry point. */
  readonly operation: Command<I, O> | Query<I, O>;
  /** Status of a successful response with a body. Default 200. */
  readonly status?: number;
  /** Prevent browsers and intermediaries from retaining sensitive responses, including errors. */
  readonly noStore?: boolean;
  /** Additional headers on a successful response with a body, e.g. for a download. */
  readonly responseHeaders?: Readonly<Record<string, string>>;
  /** Writes a non-JSON response from an authorized operation result. */
  readonly respond?: (event: H3Event, result: O) => unknown;
}

/** The body of a failure that is not an `HuvelaError` (a bug or an unavailable Host seam). */
export interface InternalErrorBody {
  readonly code: 'internal';
  readonly i18nKey: 'huvela.http.internal_error';
  /** The copy shows the correlation id, so support can find the logged error. */
  readonly params: { readonly correlationId: string };
}

const STATUS_OF: Record<ErrorCode, number> = {
  not_found: 404,
  invalid_input: 400,
  no_permission: 403,
  no_access: 403,
  version_conflict: 409,
  idempotency_replay: 409,
  unsupported: 422,
  stale_dataset: 422,
  domain_rule_violated: 422,
};

/** The HTTP status of an error code. */
export function httpStatusOf(code: ErrorCode): number {
  return STATUS_OF[code];
}

const ROUTE = Symbol.for('huvela.route');
const REQUEST_SETTINGS = 'huvela.requestSettings';
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

let demoPermissions: ((ctx: Context) => Promise<readonly PermissionCode[] | null>) | undefined;

/** The access kernel supplies the demo-only override at composition time. */
export function registerDemoPermissionSource(resolve: NonNullable<typeof demoPermissions>): void {
  demoPermissions = resolve;
}

export interface RequestSettings {
  readonly clock?: Clock;
  readonly provide?: readonly Provision[];
}

/**
 * Sets the clock and provided contributions of the contexts built for this request. For the
 * test harness and development-only middleware; it must run before the route.
 */
export function configureRequestContext(event: H3Event, settings: RequestSettings): void {
  (event.context as Record<string, unknown>)[REQUEST_SETTINGS] = settings;
}

/** The declaration of a route made with `defineHuvelaRoute`, or `null` for any other handler. */
export function describeHuvelaRoute(handler: unknown): { permission: HuvelaRoute<unknown, unknown>['permission']; operation: string } | null {
  if (typeof handler !== 'function' && (typeof handler !== 'object' || handler === null)) return null;
  const route = (handler as unknown as Record<symbol, HuvelaRoute<unknown, unknown> | undefined>)[ROUTE];
  return route ? { permission: route.permission, operation: route.operation.operation } : null;
}

function invalid(message: string, details?: unknown): HuvelaError {
  return new HuvelaError('invalid_input', { message, ...(details === undefined ? {} : { details }) });
}

async function rawInput(event: H3Event): Promise<Record<string, unknown>> {
  const params = getRouterParams(event, { decode: true });
  if (!BODY_METHODS.has(event.method)) return { ...getQuery(event), ...params };
  let body: unknown;
  try {
    body = await readBody(event);
  }
  catch (cause) {
    throw new HuvelaError('invalid_input', { message: 'The body is not valid JSON', cause });
  }
  if (body === undefined || body === null || body === '') return { ...params };
  if (typeof body !== 'object' || Array.isArray(body)) throw invalid('The body is a JSON object');
  return { ...(body as Record<string, unknown>), ...params };
}

function commandOptions(event: H3Event): CommandOptions {
  const idempotencyKey = getRequestHeader(event, 'idempotency-key');
  const ifMatch = getRequestHeader(event, 'if-match');
  let expectedVersion: number | undefined;
  if (ifMatch !== undefined) {
    const match = /^(?:W\/)?"?(\d{1,15})"?$/.exec(ifMatch.trim());
    if (!match) throw invalid('If-Match carries the version the screen last read, such as "3"');
    expectedVersion = Number(match[1]);
  }
  return {
    ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
    ...(expectedVersion === undefined ? {} : { expectedVersion }),
  };
}

function failure(event: H3Event, error: unknown, correlationId: string): HuvelaErrorBody | InternalErrorBody {
  let known: HuvelaError | null = HuvelaError.is(error) ? error : null;
  if (!known && isError(error) && error.statusCode >= 400 && error.statusCode < 500) {
    known = invalid(error.statusMessage ?? 'Bad request');
  }
  if (known) {
    setResponseStatus(event, httpStatusOf(known.code));
    return known.toJSON();
  }
  console.error(`[huvela] ${event.method} ${event.path} failed (correlation id ${correlationId})`, loggable(error));
  setResponseStatus(event, 500);
  return { code: 'internal', i18nKey: 'huvela.http.internal_error', params: { correlationId } };
}

/** Where the request came from: the client address and the user agent (contextual evidence, never authentication). */
function originOf(event: H3Event): RequestOrigin {
  return {
    address: getRequestIP(event, { xForwardedFor: true }) ?? null,
    userAgent: getRequestHeader(event, 'user-agent') ?? null,
  };
}

/** Wraps an operation as an h3 route handler. See the module comment for what it does. */
export function defineHuvelaRoute<I, O>(route: HuvelaRoute<I, O>): EventHandler {
  const handler = defineEventHandler(async (event) => {
    const settings = (event.context as Record<string, unknown>)[REQUEST_SETTINGS] as RequestSettings | undefined;
    const correlationId = correlationIdFrom(getRequestHeader(event, 'x-correlation-id'));
    setResponseHeader(event, 'x-correlation-id', correlationId);
    if (route.noStore) setResponseHeader(event, 'cache-control', 'private, no-store');
    try {
      if (route.demoOnly && !demoEnabled()) throw new HuvelaError('not_found');
      const host = getHostContext(event);
      let ctx = createContext({
        host,
        machine: getMachineCredential(event),
        correlationId,
        origin: originOf(event),
        ...(settings?.clock ? { clock: settings.clock } : {}),
        ...(settings?.provide ? { provide: settings.provide } : {}),
      });

      if (route.demoOnly && ctx.actor.kind !== 'user') throw new HuvelaError('not_found');
      if (!route.demoOnly && demoEnabled() && ctx.actor.kind === 'user' && demoPermissions) {
        const permissions = await demoPermissions(ctx);
        if (permissions !== null) {
          const held = new Set(permissions);
          ctx = withPermissionCheck(ctx, permission => permission === 'huvela.demo.switch' ? host.session.can(permission) : held.has(permission));
        }
      }
      if (route.permission !== ANY_SESSION && !ctx.can(route.permission)) {
        throw new HuvelaError('no_permission', { params: { permission: route.permission } });
      }
      const parsed = route.input.safeParse(await rawInput(event));
      if (!parsed.success) {
        throw invalid('The input does not match the route schema', {
          issues: parsed.error.issues.map(issue => ({ path: issue.path.map(String), code: issue.code, message: issue.message })),
        });
      }
      const operation = route.operation;
      const result = operation.kind === 'command'
        ? await operation(ctx, parsed.data, commandOptions(event))
        : await operation(ctx, parsed.data);
      if (result === undefined) {
        setResponseStatus(event, 204);
        return null;
      }
      setResponseStatus(event, route.status ?? 200);
      for (const [name, value] of Object.entries(route.responseHeaders ?? {})) {
        setResponseHeader(event, name, value);
      }
      return route.respond ? await route.respond(event, result) : result;
    }
    catch (error) {
      return failure(event, error, correlationId);
    }
  });
  Object.defineProperty(handler, ROUTE, { value: route });
  return handler;
}
