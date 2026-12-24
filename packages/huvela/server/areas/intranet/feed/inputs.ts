/** The shape the feed route accepts, as a zod schema (query string values). */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { PUBLICATION_KINDS } from '../publications/domain/model';
import { FEED_TABS } from './feed';

export const feedQuery = z.object({
  tab: z.enum(FEED_TABS).optional(),
  spaceId: Id.schema.optional(),
  kind: z.enum(PUBLICATION_KINDS).optional(),
  cursor: z.string().max(400).optional(),
  locale: z.string().max(10).optional(),
});
