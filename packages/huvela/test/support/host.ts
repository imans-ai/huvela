/**
 * Fakes of the Host: a session whose Permissions the test sets, and in-memory storage and jobs
 * seams. They implement the App Kit interfaces, so an operation cannot tell them from a Host.
 */
import { createHash } from 'node:crypto';
import type {
  AppDatabase, HostSession, HostUser, JobsSeam, Organization, PermissionCode, StorageSeam, StoredObjectBody,
  StoredObjectRef, StoredObjectSummary,
} from '@imans/app-kit';
import { type AppJobHandler, appJobHandler } from '@imans/app-kit/server';
import { randomId } from '../../server/kernel/ids';
import type { Clock } from '../../server/kernel/time';

// ---------------------------------------------------------------------------------------------
// Session

export interface FakeSession extends HostSession {
  /** Adds Permissions to the session. */
  grant(...permissions: PermissionCode[]): void;
  /** Removes Permissions from the session (also from a session that holds `'all'`). */
  revoke(...permissions: PermissionCode[]): void;
}

export function fakeSession(input: { user: HostUser; organization: Organization; permissions: readonly PermissionCode[] | 'all' }): FakeSession {
  const all = input.permissions === 'all';
  const held = new Set<PermissionCode>(all ? [] : input.permissions);
  const revoked = new Set<PermissionCode>();
  return {
    user: input.user,
    organization: input.organization,
    can: permission => (all ? !revoked.has(permission) : held.has(permission)),
    grant: (...permissions) => permissions.forEach((permission) => {
      held.add(permission);
      revoked.delete(permission);
    }),
    revoke: (...permissions) => permissions.forEach((permission) => {
      held.delete(permission);
      revoked.add(permission);
    }),
  };
}

// ---------------------------------------------------------------------------------------------
// Storage

export interface FakeStorage extends StorageSeam {
  /** Every stored key, for assertions. */
  keys(): string[];
}

export function fakeStorage(clock: Clock): FakeStorage {
  const objects = new Map<string, { contentType: string; body: Uint8Array; modifiedAt: Date }>();
  const pending = new Map<string, { contentType: string; sizeBytes: number }>();
  const now = () => new Date(clock.now());
  const sha256 = (body: Uint8Array) => createHash('sha256').update(body).digest('hex');
  return {
    async put({ key, contentType, body }) {
      objects.set(key, { contentType, body: new Uint8Array(body), modifiedAt: now() });
    },
    async read(key): Promise<StoredObjectBody | null> {
      const found = objects.get(key);
      if (!found) return null;
      return { contentType: found.contentType, sizeBytes: found.body.byteLength, stream: new Blob([found.body]).stream() };
    },
    async list(prefix): Promise<StoredObjectSummary[]> {
      return [...objects].filter(([key]) => key.startsWith(prefix))
        .map(([key, found]) => ({ key, sizeBytes: found.body.byteLength, modifiedAt: found.modifiedAt }));
    },
    async createUploadUrl({ key, contentType, sizeBytes }) {
      pending.set(key, { contentType, sizeBytes });
      return { url: `fake-storage://upload/${encodeURIComponent(key)}` };
    },
    async finalize(key): Promise<StoredObjectRef> {
      const found = objects.get(key);
      if (!found) throw new Error(`Nothing was uploaded under ${key}`);
      pending.delete(key);
      return { key, contentType: found.contentType, sizeBytes: found.body.byteLength, sha256: sha256(found.body) };
    },
    async createReadUrl(key, opts) {
      const query = new URLSearchParams({ ttl: String(opts?.ttlSeconds ?? 300), ...(opts?.download ? { download: opts.download } : {}) });
      return `fake-storage://read/${encodeURIComponent(key)}?${query}`;
    },
    async delete(key) {
      objects.delete(key);
    },
    keys: () => [...objects.keys()].sort(),
  };
}

// ---------------------------------------------------------------------------------------------
// Jobs

export interface EnqueuedJob {
  readonly id: string;
  readonly name: string;
  readonly payload: Record<string, unknown>;
  readonly delaySeconds?: number;
  readonly idempotencyKey?: string;
}

export interface FakeJobs extends JobsSeam {
  /** Jobs enqueued and not run yet, oldest first. */
  readonly pending: readonly EnqueuedJob[];
  /** Every job enqueued so far, run or not. */
  readonly history: readonly EnqueuedJob[];
  /**
   * Runs pending jobs, oldest first, including the follow-ups they enqueue, until none is left
   * (or only jobs not matching `name`). A handler comes from `handlers`, else from the App Kit
   * registry (`registerAppJobHandler`). Returns the jobs it ran. A handler that throws stops the
   * run and the job stays pending.
   */
  run(options?: { name?: string; handlers?: Readonly<Record<string, AppJobHandler>> }): Promise<EnqueuedJob[]>;
}

export function fakeJobs(input: { organizationId: string; database: () => AppDatabase; storage: StorageSeam }): FakeJobs {
  const pending: EnqueuedJob[] = [];
  const history: EnqueuedJob[] = [];
  const jobs: FakeJobs = {
    async enqueue(name, payload, opts) {
      const duplicate = opts?.idempotencyKey === undefined
        ? undefined
        : history.find(job => job.name === name && job.idempotencyKey === opts.idempotencyKey);
      if (duplicate) return { id: duplicate.id };
      const job: EnqueuedJob = {
        id: randomId(),
        name,
        payload: structuredClone(payload),
        ...(opts?.delaySeconds === undefined ? {} : { delaySeconds: opts.delaySeconds }),
        ...(opts?.idempotencyKey === undefined ? {} : { idempotencyKey: opts.idempotencyKey }),
      };
      pending.push(job);
      history.push(job);
      return { id: job.id };
    },
    get pending() {
      return [...pending];
    },
    get history() {
      return [...history];
    },
    async run(options = {}) {
      const ran: EnqueuedJob[] = [];
      const next = () => pending.find(job => !options.name || job.name === options.name);
      for (let job = next(); job; job = next()) {
        const handler = options.handlers?.[job.name] ?? appJobHandler(job.name);
        if (!handler) throw new Error(`No handler for job ${job.name}: register one or pass it in handlers`);
        await handler({
          id: job.id,
          organizationId: input.organizationId,
          payload: structuredClone(job.payload),
          attempt: 1,
          database: { driver: 'pglite', db: input.database() },
          storage: input.storage,
          jobs,
          heartbeat: async () => {},
          signal: new AbortController().signal,
        });
        pending.splice(pending.indexOf(job), 1);
        ran.push(job);
        if (ran.length > 1000) throw new Error('More than 1000 jobs in one run: a job keeps enqueueing itself');
      }
      return ran;
    },
  };
  return jobs;
}
