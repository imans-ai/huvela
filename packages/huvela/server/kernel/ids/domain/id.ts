/**
 * The row identifier of ADR 0013: a UUID, branded once it has been generated or validated.
 */
import { z } from 'zod';
import { HuvelaError } from '../../errors';
import { isUuid, uuidV5 } from './uuid';

declare const idBrand: unique symbol;
/** A row id: a lowercase UUID (v7 for ordinary rows, v4 where time must not leak, v5 in demo data). */
export type Id = string & { readonly [idBrand]: true };

/** The root of Huvela's deterministic ids; never change it, or every demo id changes. */
const HUVELA_NAMESPACE = '047910e4-352b-472e-9954-aaaa7a332a51';

/**
 * The same id for the same namespace and key, every time (UUID v5 of the key under a namespace
 * derived from Huvela's root). For demo data and fixtures, never for customer records.
 */
export function deterministicId(namespace: string, key: string): Id {
  if (!namespace || !key) throw new TypeError('A deterministic id needs a namespace and a key');
  return uuidV5(uuidV5(HUVELA_NAMESPACE, namespace), key) as Id;
}

function parseId(text: string): Id {
  const lower = typeof text === 'string' ? text.toLowerCase() : text;
  if (!isUuid(lower)) throw new HuvelaError('invalid_input', { message: 'Expected a UUID', details: { expected: 'id' } });
  return lower as Id;
}

export const Id = {
  /** Read a UUID from the wire (any case; written lowercase), or `invalid_input`. */
  parse: parseId,
  is: (text: unknown): text is Id => isUuid(text),
  /** A zod schema for an id on the wire. */
  get schema() {
    return z.string().transform((text, ctx) => {
      try {
        return parseId(text);
      }
      catch {
        ctx.addIssue({ code: 'custom', message: 'Expected a UUID' });
        return z.NEVER;
      }
    });
  },
};
