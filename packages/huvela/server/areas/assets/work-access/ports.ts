/**
 * Ports of operation group `work-access` (ADR 0085). Re-exported by the area's `ports.ts`.
 *
 * - **`WorkAccessProvisioner`**: how access to a Work Resource is granted and removed (`grant`,
 *   `revoke`, `status`). The only provider now is `manual`, which turns each call into a line in the
 *   Custodian's queue and answers `pending`; an identity provider later is another provider,
 *   registered by key from a composition file. A provider never receives or returns a credential.
 * - **Cleared to Start**: activating a Work Access is refused while the relationship is not Cleared
 *   to Start. The `journeys` area answers it (`journeys.clearance`) and registers itself from
 *   composition. An unwired port fails closed.
 */
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';

/** What a provider is told about one Work Access: references and the account identifier, nothing else. */
export interface ProvisionedAccess {
  readonly accessId: Id;
  readonly relationshipId: Id;
  readonly workResourceId: Id;
  readonly level: string;
  readonly accountIdentifier: string | null;
}

export interface WorkAccessProvisioner {
  readonly key: string;
  /** Asks for the access; `active` when the provider confirms it at once. */
  grant(ctx: CommandContext, access: ProvisionedAccess): Promise<'pending' | 'active'>;
  /** Asks for the removal; `removed` when confirmed at once, `failed` when refused. */
  revoke(ctx: CommandContext, access: ProvisionedAccess): Promise<'pending' | 'removed' | 'failed'>;
  status(ctx: OperationContext, access: ProvisionedAccess): Promise<'pending' | 'active' | 'removed' | 'failed' | 'unknown'>;
}

/** The manual provider: a person in the Custodian's queue does it and confirms it. */
export const manualProvisioner: WorkAccessProvisioner = {
  key: 'manual',
  async grant() {
    return 'pending';
  },
  async revoke() {
    return 'pending';
  },
  async status() {
    return 'unknown';
  },
};

const provisioners = new Map<string, WorkAccessProvisioner>([['manual', manualProvisioner]]);

/** Registers a provider by key; called from a composition file. Returns the unregistration, for tests. */
export function registerWorkAccessProvisioner(provisioner: WorkAccessProvisioner): () => void {
  if (provisioner.key === 'manual') throw new TypeError('The manual provisioner is built in');
  provisioners.set(provisioner.key, provisioner);
  return () => {
    if (provisioners.get(provisioner.key) === provisioner) provisioners.delete(provisioner.key);
  };
}

/** The provider of a key, or the manual one when none is registered under it. */
export function provisionerFor(key: string): WorkAccessProvisioner {
  return provisioners.get(key) ?? manualProvisioner;
}

/** The provider keys a Work Resource may name. */
export function provisionerKeys(): string[] {
  return [...provisioners.keys()];
}

export type Clearance = 'yes' | 'no' | 'unknown';
export type StartClearance = (ctx: OperationContext, input: { relationshipId: Id; date: LocalDate }) => Promise<Clearance>;

let clearance: StartClearance | null = null;

/** Registers who answers Cleared to Start (the `journeys` area). Returns the unregistration, for tests. */
export function registerStartClearance(answer: StartClearance): () => void {
  clearance = answer;
  return () => {
    if (clearance === answer) clearance = null;
  };
}

/** Whether a relationship is Cleared to Start on a date. */
export async function clearedToStart(ctx: OperationContext, input: { relationshipId: Id; date: LocalDate }): Promise<Clearance> {
  if (clearance) return clearance(ctx, input);
  return 'unknown';
}
