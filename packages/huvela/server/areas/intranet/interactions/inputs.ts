/**
 * The shapes the post, comment, reaction and guidelines routes accept, as zod schemas (the screens
 * mirror them). Shape only: visibility, the guidelines, restrictions, limits and every rule are
 * checked by the module, which reports each refused field.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { attachments } from '../publications/inputs';
import { REACTIONS, TARGET_KINDS } from './domain/model';

const mentions = z.array(Id.schema).max(20).nullable().optional();

export const savePostInput = z.object({
  spaceId: Id.schema.nullable().optional(),
  bodyHtml: z.string().max(100000),
  locale: z.string().max(10).nullable().optional(),
  mentions,
  commentsOpen: z.boolean().nullable().optional(),
  attachments,
});

export const editPostInput = savePostInput.extend({ id: Id.schema });

export const ownTargetInput = z.object({ kind: z.enum(TARGET_KINDS), id: Id.schema });

export const commentInput = z.object({
  publicationId: Id.schema,
  parentId: Id.schema.nullable().optional(),
  bodyHtml: z.string().max(50000),
  mentions,
  attachments,
});

export const editCommentInput = z.object({ id: Id.schema, bodyHtml: z.string().max(50000), mentions });

export const reactionInput = z.object({
  target: z.object({ kind: z.enum(TARGET_KINDS), id: Id.schema }),
  code: z.enum(REACTIONS).nullable(),
});

export const threadQuery = z.object({ publicationId: Id.schema });

export const guidelinesQuery = z.object({});

export const confirmGuidelinesInput = z.object({ version: z.number().int().min(1) });

export const mentionCandidatesQuery = z.object({
  publicationId: Id.schema.nullable().optional(),
  spaceId: Id.schema.nullable().optional(),
  text: z.string().max(80),
});

export const composerQuery = z.object({});
