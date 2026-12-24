/**
 * `createTestContext({ clock, organization })`: an Organization on this test file's in-memory
 * database, with a fake Host session, fake storage and jobs, a fake people port and an injected
 * clock, and no Nuxt and no Host. `t.ctx` is what entry points take; `t.request(route, …)` calls a
 * route through the real route wrapper.
 */
import type { AppDatabase, HostUser, Organization, PermissionCode } from '@imans/app-kit';
import { setHostContext, setMachineCredential } from '@imans/app-kit/server';
import { type EventHandler, createApp, eventHandler, toWebHandler } from 'h3';
import { compose } from '../../server/composition';
import { type Context, configureRequestContext, createContext } from '../../server/kernel/http';
import { providePeoplePort } from '../../server/kernel/people-port';
import { type Clock, Instant, fixedClock } from '../../server/kernel/time';
import { testDatabase } from './database';
import { type FakeJobs, type FakeSession, type FakeStorage, fakeJobs, fakeSession, fakeStorage } from './host';
import { type FakePeople, fakePeople } from './people';

/** The instant test clocks read unless a test gives its own. */
export const TEST_NOW = Instant.parse('2026-11-14T12:00:00.000Z');

export interface TestContextOptions {
  /** Default: a fixed clock at `TEST_NOW`. */
  readonly clock?: Clock;
  /** The Organization's id, or more of it. Default: a new Organization for every context. */
  readonly organization?: string | Partial<Organization>;
  /** The session's Permissions. Default none: grant what the test needs (`t.session.grant`). */
  readonly permissions?: readonly PermissionCode[] | 'all';
  readonly user?: Partial<HostUser>;
  /** Act as a machine principal (an API key) instead of a Host User. */
  readonly machine?: { readonly id: string; readonly label: string; readonly actsAsUserId?: string };
}

export interface TestRequest {
  readonly method?: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Route parameters, as the file name's `[param]` would give them. */
  readonly params?: Readonly<Record<string, string>>;
  readonly query?: Readonly<Record<string, string | readonly string[]>>;
  /** Sent as JSON. */
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface TestResponse<T = unknown> {
  readonly status: number;
  /** The parsed JSON body, or `null` when there is none. */
  readonly body: T;
  readonly headers: Headers;
}

export interface TestContext {
  /** The request context entry points take. */
  readonly ctx: Context;
  readonly organization: Organization;
  readonly clock: Clock;
  readonly session: FakeSession;
  readonly storage: FakeStorage;
  readonly jobs: FakeJobs;
  /** The fake people port every context of this test context uses; populate it. */
  readonly people: FakePeople;
  /**
   * The raw database, to arrange rows a test cannot create through an entry point yet. Assert
   * through entry points, not through this.
   */
  readonly db: AppDatabase;
  /** Calls a route made with `defineHuvelaRoute` through h3, as this session. */
  request<T = unknown>(route: EventHandler, request?: TestRequest): Promise<TestResponse<T>>;
  /** A second Organization on the same database, with the same clock and its own session. */
  otherOrganization(options?: Omit<TestContextOptions, 'clock'>): Promise<TestContext>;
  /**
   * Another Host User of the same Organization, with their own session (no Permissions unless
   * given), sharing the database, the clock, the storage and the fake people port: for access
   * tests, where who acts matters.
   */
  asUser(user: Partial<HostUser> & { readonly id: string }, options?: { readonly permissions?: readonly PermissionCode[] | 'all' }): Promise<TestContext>;
  /**
   * A machine principal of the same Organization (a Device's credential, `device:<id>`), sharing
   * the database, the clock, the storage and the fake people port, as `asUser` does.
   */
  asMachine(machine: NonNullable<TestContextOptions['machine']>): Promise<TestContext>;
}

let organizations = 0;

function organizationFrom(option: TestContextOptions['organization']): Organization {
  organizations += 1;
  const given = typeof option === 'string' ? { id: option } : option ?? {};
  return { id: given.id ?? `org-test-${organizations}`, name: given.name ?? `Test Organization ${organizations}`, locales: given.locales ?? ['pt-br', 'en'] };
}

export async function createTestContext(options: TestContextOptions = {}): Promise<TestContext> {
  return buildTestContext(options, null);
}

async function buildTestContext(options: TestContextOptions, shared: { organization: Organization; people: FakePeople; storage: FakeStorage } | null): Promise<TestContext> {
  // What the server does at boot: every module's registration, among them the audit commit check.
  compose();
  const { db, driver } = await testDatabase();
  const clock = options.clock ?? fixedClock(TEST_NOW);
  const organization = shared?.organization ?? organizationFrom(options.organization);
  const user: HostUser = { id: `user-${organization.id}`, name: 'Test User', email: 'test.user@example.test', ...options.user };
  const session = fakeSession({ user, organization, permissions: options.permissions ?? [] });
  const storage = shared?.storage ?? fakeStorage(clock);
  const jobs = fakeJobs({ organizationId: organization.id, database: () => db, storage });
  const people = shared?.people ?? fakePeople();
  const host = { session, database: { driver, db }, storage, jobs };
  const machine = options.machine
    ? { id: options.machine.id, organizationId: organization.id, label: options.machine.label, permissions: [], ...(options.machine.actsAsUserId ? { actorUserId: options.machine.actsAsUserId } : {}) }
    : null;
  const provide = [providePeoplePort(people)];

  return {
    ctx: createContext({ host, machine, clock, provide }),
    organization,
    clock,
    session,
    storage,
    jobs,
    people,
    db,
    async request<T>(route: EventHandler, request: TestRequest = {}): Promise<TestResponse<T>> {
      const app = createApp();
      app.use(eventHandler((event) => {
        setHostContext(event, host as never);
        if (machine) setMachineCredential(event, machine);
        event.context.params = { ...request.params };
        configureRequestContext(event, { clock, provide });
      }));
      app.use(route);
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(request.query ?? {})) {
        for (const item of typeof value === 'string' ? [value] : value) query.append(key, item);
      }
      const response = await toWebHandler(app)(new Request(`http://huvela.test/${query.toString() ? `?${query}` : ''}`, {
        method: request.method ?? 'GET',
        headers: { ...(request.body === undefined ? {} : { 'content-type': 'application/json' }), ...request.headers },
        ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
      }));
      const text = await response.text();
      return { status: response.status, body: (text === '' ? null : JSON.parse(text)) as T, headers: response.headers };
    },
    otherOrganization: other => createTestContext({ ...other, clock }),
    asUser: (other, settings = {}) => buildTestContext({ clock, user: { name: other.id, email: `${other.id}@example.test`, ...other }, permissions: settings.permissions ?? [] }, { organization, people, storage }),
    asMachine: machine => buildTestContext({ clock, machine }, { organization, people, storage }),
  };
}
