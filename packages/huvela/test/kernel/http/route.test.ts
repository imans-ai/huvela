/**
 * The route wrapper, called through h3 with the harness's fake Host (no Nuxt): input assembly,
 * the Permission check, headers and the error-to-HTTP mapping.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import healthRoute from '../../../server/api/huvela/ui/health.get';
import { HuvelaError, ERROR_CODES, type ErrorCode } from '../../../server/kernel/errors';
import { ANY_SESSION, defineHuvelaRoute, defineCommand, defineQuery } from '../../../server/kernel/http';
import { createFixtureTables, createTestContext, recordTestAuditEvent } from '../../support';
import { createNote, listNotes } from '../../support/example';
import { exampleNote } from '../../support/example/schema';

beforeAll(() => createFixtureTables({ exampleNote }));

const echo = defineQuery('test.echo', async (ctx, input: Record<string, unknown>) => ({
  input, actor: ctx.actor, now: ctx.clock.now(), organizationId: ctx.organization.id,
}));
const echoRoute = (input: z.ZodType<Record<string, unknown>> = z.record(z.string(), z.unknown())) =>
  defineHuvelaRoute({ permission: 'huvela.test.use', input, operation: echo });

describe('the health route', () => {
  it('answers any signed-in session with the session\'s Organization', async () => {
    const t = await createTestContext({ organization: 'org-health' });
    const response = await t.request(healthRoute);
    expect(response).toMatchObject({ status: 200, body: { ok: true, organizationId: 'org-health' } });
    expect(response.headers.get('x-correlation-id')).toMatch(/^[\w.:-]{8,}$/);
  });
});

describe('input', () => {
  it('is the query string merged with the route parameters, which win', async () => {
    const t = await createTestContext({ permissions: ['huvela.test.use'] });
    const route = echoRoute(z.object({ id: z.string(), page: z.coerce.number().int() }));
    const response = await t.request(route, { params: { id: 'from-path' }, query: { id: 'from-query', page: '2' } });
    expect(response).toMatchObject({ status: 200, body: { input: { id: 'from-path', page: 2 } } });
  });

  it('is the JSON body merged with the route parameters for writes', async () => {
    const t = await createTestContext({ permissions: ['huvela.test.use'] });
    const response = await t.request(echoRoute(), { method: 'POST', params: { id: 'p' }, body: { id: 'b', name: 'x' } });
    expect(response.body).toMatchObject({ input: { id: 'p', name: 'x' } });
  });

  it('never carries the Organization: the session\'s wins over anything sent', async () => {
    const t = await createTestContext({ organization: 'org-mine', permissions: ['huvela.test.use'] });
    const response = await t.request(echoRoute(), { method: 'POST', body: { organizationId: 'org-theirs' } });
    expect(response.body).toMatchObject({ organizationId: 'org-mine' });
  });

  it('refuses a body that is not a JSON object, and reads no body as empty', async () => {
    const t = await createTestContext({ permissions: ['huvela.test.use'] });
    const array = await t.request(echoRoute(), { method: 'POST', body: [1, 2] });
    expect(array).toMatchObject({ status: 400, body: { code: 'invalid_input' } });
    const empty = await t.request(echoRoute(), { method: 'POST' });
    expect(empty).toMatchObject({ status: 200, body: { input: {} } });
  });

  it('is not even read without the Permission', async () => {
    const t = await createTestContext();
    const response = await t.request(echoRoute(z.object({ required: z.string() })), { method: 'POST', body: {} });
    expect(response).toMatchObject({ status: 403, body: { code: 'no_permission', params: { permission: 'huvela.test.use' } } });
  });
});

describe('the context', () => {
  it('has the injected clock and the Host User as actor', async () => {
    const t = await createTestContext({ permissions: ['huvela.test.use'], user: { id: 'user-ana', name: 'Ana Prado' } });
    const response = await t.request(echoRoute());
    expect(response.body).toMatchObject({ now: '2026-11-14T12:00:00.000Z', actor: { kind: 'user', userId: 'user-ana', name: 'Ana Prado' } });
  });

  it('has a machine principal as actor for an API key', async () => {
    const t = await createTestContext({ permissions: ['huvela.test.use'], machine: { id: 'key-1', label: 'Payroll export', actsAsUserId: 'user-ana' } });
    const response = await t.request(echoRoute());
    expect(response.body).toMatchObject({ actor: { kind: 'machine', principalId: 'key-1', label: 'Payroll export', actsAsUserId: 'user-ana' } });
  });

  it('keeps a well-formed correlation id sent by the caller', async () => {
    const t = await createTestContext({ permissions: ['huvela.test.use'] });
    const kept = await t.request(echoRoute(), { headers: { 'x-correlation-id': 'screen-1234-abcd' } });
    expect(kept.headers.get('x-correlation-id')).toBe('screen-1234-abcd');
    const replaced = await t.request(echoRoute(), { headers: { 'x-correlation-id': 'bad id<script>' } });
    expect(replaced.headers.get('x-correlation-id')).not.toBe('bad id<script>');
  });
});

describe('commands', () => {
  const create = defineHuvelaRoute({ permission: 'huvela.test.use', input: z.object({ title: z.string() }), operation: createNote, status: 201 });

  it('take the idempotency key from its header', async () => {
    const t = await createTestContext({ permissions: ['huvela.test.use'] });
    const request = { method: 'POST' as const, body: { title: 'Once' }, headers: { 'idempotency-key': 'form-submit-1' } };
    const first = await t.request(create, request);
    const again = await t.request(create, request);
    expect(first.status).toBe(201);
    expect(again.body).toEqual(first.body);
    expect(await listNotes(t.ctx, {})).toHaveLength(1);
    const changed = await t.request(create, { ...request, body: { title: 'Other' } });
    expect(changed).toMatchObject({ status: 409, body: { code: 'idempotency_replay' } });
  });

  it('refuse an If-Match that is not a version', async () => {
    const t = await createTestContext({ permissions: ['huvela.test.use'] });
    const response = await t.request(create, { method: 'POST', body: { title: 'x' }, headers: { 'if-match': 'yesterday' } });
    expect(response).toMatchObject({ status: 400, body: { code: 'invalid_input' } });
  });

  it('answer 204 when they return nothing', async () => {
    const t = await createTestContext({ permissions: ['huvela.test.use'] });
    const nothing = defineCommand('test.nothing', async (ctx) => {
      await recordTestAuditEvent(ctx);
    });
    const response = await t.request(defineHuvelaRoute({ permission: 'huvela.test.use', input: z.object({}), operation: nothing }), { method: 'POST' });
    expect(response).toMatchObject({ status: 204, body: null });
  });
});

describe('errors', () => {
  const failing = (error: () => unknown) => defineHuvelaRoute({
    permission: ANY_SESSION,
    input: z.object({}),
    operation: defineQuery('test.fail', async () => {
      throw error();
    }),
  });

  const STATUS: Record<ErrorCode, number> = {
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

  it.each(ERROR_CODES)('%s has its HTTP status and its JSON as the body', async (code) => {
    const t = await createTestContext();
    const error = new HuvelaError(code, { params: { rule: 'r1' }, details: { why: 'test' } });
    const response = await t.request(failing(() => error));
    expect(response.status).toBe(STATUS[code]);
    expect(response.body).toEqual(error.toJSON());
  });

  it('anything else is a 500 that reveals nothing but the correlation id', async () => {
    const t = await createTestContext();
    const original = console.error;
    console.error = () => {};
    try {
      const response = await t.request(failing(() => new Error('secret table name')), { headers: { 'x-correlation-id': 'corr-0000-test' } });
      expect(response).toMatchObject({ status: 500 });
      expect(response.body).toEqual({ code: 'internal', i18nKey: 'huvela.http.internal_error', params: { correlationId: 'corr-0000-test' } });
    }
    finally {
      console.error = original;
    }
  });
});
