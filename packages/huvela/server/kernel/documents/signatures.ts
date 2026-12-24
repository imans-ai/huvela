/**
 * The Signature Provider port (ADR 0011): a qualified or external signature is collected by a
 * service a Host supplies, never pretended by Huvela. No adapter is built in; with none
 * registered, a request at a level only a provider records answers a typed `unsupported` and
 * records nothing.
 *
 * A provider is registered from a composition file (`registerSignatureProvider`) with the levels it
 * collects. When a request at such a level is made, the module calls `start` inside the command and
 * keeps the provider's reference on the request. How the signed file and its Evidence come back (a
 * version of origin `signed` and an Acceptance authenticated by `signature_provider`) is decided
 * with the first real provider; it is not built here.
 *
 * A provider may also sign files Huvela generates with a certificate it holds:
 * `signDetached(bytes, holder)` answers a detached CAdES signature of the bytes, made with the
 * developer's or the employer's certificate. Callers (the Brazil pack's AFD and AEJ, through
 * composition) ask `signDetached(ctx, { bytes, holder, legalEntityId? })` here and never a
 * provider: with none that holds that certificate, the answer is a typed `unsupported`, and the
 * caller keeps producing an unsigned draft.
 * `detachedSigning(holder)` says beforehand whether one would answer.
 */
import { createHash } from 'node:crypto';
import { HuvelaError } from '../errors';
import type { CommandContext, OperationContext } from '../http';
import type { Id } from '../ids';
import type { AcceptanceLevel } from './domain/acceptance';

/** What a provider receives to start collecting a signature. Never a storage key. */
export interface SignatureStart {
  readonly requestId: Id;
  readonly documentId: Id;
  readonly versionId: Id;
  readonly personId: Id;
  readonly level: AcceptanceLevel;
  /** SHA-256 of the bytes to sign. */
  readonly contentHash: string;
  readonly fileName: string;
  readonly mediaType: string;
}

/** Whose certificate signs a file: the software's developer or the employer. */
export const SIGNING_HOLDERS = ['developer', 'employer'] as const;
export type SigningHolder = (typeof SIGNING_HOLDERS)[number];

/** Where a detached signature is asked: the Organization and, for the employer's certificate, the Legal Entity whose it is. */
export interface SigningScope {
  readonly organizationId: string;
  readonly legalEntityId: Id | null;
}

export interface SignatureProvider {
  /** A short code kept on the request (`clicksign`, `icp-brasil`). */
  readonly key: string;
  /** The levels it collects; a built-in level is never sent to a provider. Empty for one that only signs files. */
  readonly levels: readonly AcceptanceLevel[];
  /** Starts collecting the signature inside the requesting command; returns the provider's reference. */
  start(ctx: CommandContext, input: SignatureStart): Promise<{ readonly reference: string }>;
  /** The certificates it signs files with; with `signDetached` and none listed, both. */
  readonly holders?: readonly SigningHolder[];
  /**
   * A detached CAdES signature of `bytes`, made with the holder's certificate (the third argument
   * names the Organization and, for the employer, the Legal Entity). A provider that signs no files
   * leaves it out.
   */
  signDetached?(bytes: Uint8Array, holder: SigningHolder, scope: SigningScope): Promise<Uint8Array>;
}

const providers = new Map<string, SignatureProvider>();

/** Registers a provider (from a composition file). Returns the unregistration, for tests. */
export function registerSignatureProvider(provider: SignatureProvider): () => void {
  providers.set(provider.key, provider);
  return () => {
    if (providers.get(provider.key) === provider) providers.delete(provider.key);
  };
}

/** The levels some registered provider collects. */
export function providerLevels(): AcceptanceLevel[] {
  return [...new Set([...providers.values()].flatMap(provider => provider.levels))];
}

/** The provider for a level, or a typed `unsupported` saying none is registered. */
export function providerFor(level: AcceptanceLevel): SignatureProvider {
  const found = [...providers.values()].find(provider => provider.levels.includes(level));
  if (found) return found;
  throw new HuvelaError('unsupported', {
    i18nKey: 'huvela.acceptance.errors.signature_provider_unavailable',
    params: { level },
    message: `documents: no Signature Provider collects ${level}`,
    details: { rule: 'documents.signature_provider_unavailable', fields: ['level'] },
  });
}

// ---------------------------------------------------------------------------------------------
// Detached signatures of generated files

/** A detached signature of a file, with what a caller stores beside it. */
export interface DetachedSignature {
  /** The provider that signed (its `key`). */
  readonly providerKey: string;
  readonly holder: SigningHolder;
  /** Always a detached CAdES signature. */
  readonly format: 'cades';
  /** The signature file's bytes. */
  readonly signature: Uint8Array;
  /** SHA-256 of the bytes signed. */
  readonly contentHash: string;
  /** UTC instant, ISO 8601. */
  readonly signedAt: string;
}

export interface SignDetachedInput {
  readonly bytes: Uint8Array;
  readonly holder: SigningHolder;
  /** The Legal Entity whose certificate signs; required for the employer. */
  readonly legalEntityId?: Id | null;
}

function signerFor(holder: SigningHolder): SignatureProvider | undefined {
  return [...providers.values()].find((provider) => {
    const holders: readonly SigningHolder[] = provider.holders ?? SIGNING_HOLDERS;
    return provider.signDetached !== undefined && holders.includes(holder);
  });
}

/** Whether some registered provider signs files with the holder's certificate. */
export function detachedSigning(holder: SigningHolder): boolean {
  return signerFor(holder) !== undefined;
}

/**
 * Signs a generated file with the developer's or the employer's certificate through the registered
 * provider that holds it. With none, a typed `unsupported` (rule
 * `documents.detached_signing_unavailable`): the caller produces its unsigned draft. Refused as
 * invalid input: no bytes, a holder that is not one, or the employer without a Legal Entity.
 */
export async function signDetached(ctx: OperationContext, input: SignDetachedInput): Promise<DetachedSignature> {
  if (!(SIGNING_HOLDERS as readonly string[]).includes(input.holder)) throw invalidSigning('holder', 'signing_holder_unknown');
  if (input.bytes.byteLength === 0) throw invalidSigning('bytes', 'signing_empty_file');
  const legalEntityId = input.legalEntityId ?? null;
  if (input.holder === 'employer' && legalEntityId === null) throw invalidSigning('legalEntityId', 'signing_employer_entity');
  const provider = signerFor(input.holder);
  if (!provider?.signDetached) {
    throw new HuvelaError('unsupported', {
      i18nKey: 'huvela.acceptance.errors.detached_signing_unavailable',
      params: { holder: input.holder },
      message: `documents: no Signature Provider signs files with the ${input.holder}'s certificate`,
      details: { rule: 'documents.detached_signing_unavailable', fields: ['holder'] },
    });
  }
  const signature = await provider.signDetached(input.bytes, input.holder, { organizationId: ctx.organization.id, legalEntityId });
  if (signature.byteLength === 0) throw new Error(`documents: the Signature Provider ${provider.key} answered an empty signature`);
  return {
    providerKey: provider.key,
    holder: input.holder,
    format: 'cades',
    signature,
    contentHash: createHash('sha256').update(input.bytes).digest('hex'),
    signedAt: ctx.clock.now(),
  };
}

function invalidSigning(field: string, rule: string): HuvelaError {
  const i18nKey = `huvela.acceptance.errors.${rule}`;
  return new HuvelaError('invalid_input', {
    i18nKey,
    message: `documents: ${rule}`,
    details: { rule: `documents.${rule}`, fields: [field], issues: [{ path: [field], code: rule, message: i18nKey }] },
  });
}
