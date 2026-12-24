/**
 * Ports declared by operation group `talent` of the `recruiting` area (pack ports, ports other
 * modules implement, registries). Re-exported by the area's `ports.ts`.
 */
import { definePort } from '../../../kernel/country';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant, LocalDate } from '../../../kernel/time';

export interface TalentPeriods {
  readonly consentMonths: number;
  readonly renewalDays: number;
  readonly noticeDays: number;
  readonly silenceDays: number;
  readonly suppressionReviewMonths: number;
}

export const talentPeriods = definePort<TalentPeriods>({ name: 'recruiting.talentPeriods', statutory: false, labelKey: 'huvela.recruiting.talent.periods' });

export interface PoolProof {
  readonly givenBy?: 'subject' | 'guardian';
  readonly guardian?: { readonly name: string; readonly relation?: string | null } | null;
  readonly givenAt?: Instant | null;
}

export interface PoolConsentPort {
  record(ctx: CommandContext, input: PoolProof & {
    personId: Id; legalEntityId: Id; evidenceDocumentId: Id; textVersionId: Id; expiresOn: LocalDate;
  }): Promise<{ id: Id; evidenceDocumentId: Id | null; textVersionId: Id | null; expiresOn: LocalDate | null; means: string; version: number }>;
  withdraw(ctx: CommandContext, input: { id: Id; reason?: string }, version: number | undefined): Promise<void>;
}

let consent: PoolConsentPort | null = null;

export function registerPoolConsentPort(adapter: PoolConsentPort) {
  consent = adapter;
}

export function poolConsents(): PoolConsentPort {
  if (!consent) throw new HuvelaError('unsupported', { message: 'The pool Consent port is not registered' });
  return consent;
}
