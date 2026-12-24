/**
 * The shapes the Inbox routes accept, as zod schemas. Shape only: the query checks the cursor, and
 * `markSeen` whether the item is one of the viewer's own.
 */
import { z } from 'zod';
import { INBOX_KINDS } from './domain/order';
import { MAX_PAGE_SIZE } from './reads';

export const empty = z.object({});

export const pageQuery = z.object({
  kind: z.enum(INBOX_KINDS).optional(),
  after: z.string().min(1).max(500).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
});

export const historyQuery = pageQuery;

export const seen = z.object({
  id: z.string().min(3).max(300),
});
