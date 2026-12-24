/**
 * The port the `devices` kernel module reads to find who a kiosk identifier names: the Worker
 * Directory. A worker types a Registration Number, or scans a badge whose code carries it; the
 * Registration Number is the people area's, which a kernel module never imports, so the people area
 * answers through this port, registered from `server/composition/devices.ts`.
 *
 * Registration Numbers are unique within a Legal Entity, so a worker with relationships in two
 * Legal Entities is found by the kiosk's own Legal Entity. Only a relationship in force on the date
 * is an answer.
 */
import { HuvelaError } from '../errors';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import type { LocalDate } from '../time';

/** Who an identifier names. */
export interface IdentifiedWorker {
  readonly personId: Id;
  readonly relationshipId: Id;
}

export interface WorkerDirectory {
  /** The relationship of `legalEntityId` that `identifier` names and that is in force on `on`, or `null`. */
  find(ctx: OperationContext, input: { readonly legalEntityId: Id; readonly identifier: string; readonly on: LocalDate }): Promise<IdentifiedWorker | null>;
}

let registered: WorkerDirectory | null = null;

/** Registers the Worker Directory (composition only). Returns what restores the previous one, for tests. */
export function registerWorkerDirectory(directory: WorkerDirectory): () => void {
  const previous = registered;
  registered = directory;
  return () => {
    registered = previous;
  };
}

/** The registered Worker Directory; `unsupported` when nothing answers. */
export function workerDirectory(): WorkerDirectory {
  if (!registered) throw new HuvelaError('unsupported', { message: 'devices: no Worker Directory is registered' });
  return registered;
}
