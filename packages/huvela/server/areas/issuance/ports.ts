import type { CommandContext, OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import type { LocalDate } from '../../kernel/time';
import type { Identified } from '../../kernel/devices';

export interface DueOption {
  id: Id;
  label: string;
  sizes?: readonly string[];
}

export interface DueLine {
  key: string;
  label: string;
  kind: string;
  reason: 'rule' | 'kit' | 'replacement' | 'requested';
  size?: string | null;
  options: readonly DueOption[];
  quantity?: number;
  conditions?: readonly { value: string; labelKey: string }[];
  needsGuidance?: boolean;
}

export interface Selection {
  key: string;
  optionId?: Id;
  quantity: number;
  size?: string;
  guidance?: string;
  exceptionReason?: string;
  condition?: string;
}

export interface HeldLine {
  ownerRef: Id;
  kind: string;
  label: string;
  quantity?: number;
  size?: string | null;
  acceptanceId?: Id | null;
}

export interface SourceSubject { relationshipId: Id; asOf: LocalDate }

/** A source authorizes every operation itself. An inaccessible due line is only counted. The
 * pending read reports owner reversals for the already-authorized sitting, including historical
 * records that no longer occur in holdings. Do not return private owner data in these statuses. */
export interface IssuanceSource {
  key: string;
  owner: string;
  due(ctx: OperationContext, input: SourceSubject): Promise<{ lines: readonly DueLine[]; elsewhere: number }>;
  commit(ctx: CommandContext, input: SourceSubject & { issuanceId: Id; selections: readonly Selection[]; place: string }): Promise<readonly HeldLine[]>;
  holdings(ctx: OperationContext, input: SourceSubject): Promise<readonly HeldLine[]>;
  pending(ctx: OperationContext, input: SourceSubject & { scope: 'self' | 'team' | 'counter'; ownerRefs: readonly Id[] }): Promise<readonly { ownerRef: Id; withdrawn?: boolean; disputed?: boolean }[]>;
  dispute(ctx: CommandContext, input: { ownerRef: Id; account: string; worker?: Identified }): Promise<unknown>;
}

const sources = new Map<string, IssuanceSource>();

export function registerSource(source: IssuanceSource): void {
  const existing = sources.get(source.key);
  if (existing === source) return;
  if (existing) throw new TypeError(`Issuance source already registered: ${source.key}`);
  sources.set(source.key, source);
}

export function issuanceSources(): readonly IssuanceSource[] {
  return [...sources.values()];
}
