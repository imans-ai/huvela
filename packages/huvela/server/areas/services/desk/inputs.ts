/**
 * The shapes the Desk routes accept, as zod schemas. Shape only: keys, profiles, persons and every
 * rule are checked by the module, which reports each refused field.
 */
import { z } from 'zod';
import { CONTACT_METHODS } from './schema';
import { listOf, listOfIds, listOfText, listParams } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { SERVICE_CATEGORIES } from '../offer/domain/catalog';
import { REQUEST_ORIGINS, REQUEST_STATES } from '../requests/domain/lifecycle';
import { WORKLIST_VIEWS } from './worklist';

export const desksQuery = z.object({});

export const saveDeskInput = z.object({
  key: z.string().max(60),
  name: z.string().max(400),
  profiles: z.array(z.string().max(100)).max(50),
  members: z.array(z.string().max(60)).max(500).nullable().optional(),
  leads: z.array(z.string().max(60)).max(100).optional(),
  fallback: z.boolean().optional(),
});

/** `GET /api/huvela/ui/services/worklist`: the list grammar's query values. */
export const worklistQuery = z.object({
  view: z.enum(WORKLIST_VIEWS).optional(),
  ...listParams,
  service: listOfText,
  category: listOf(SERVICE_CATEGORIES),
  desk: listOfText,
  state: listOf(REQUEST_STATES),
  legalEntity: listOfIds,
  origin: listOf(REQUEST_ORIGINS),
  priority: listOf(['normal', 'urgent'] as const),
  assignee: z.union([z.literal('none'), Id.schema]).optional(),
});

/** A request's panel and templates, under `/desk/requests/[id]`. */
export const requestPartQuery = z.object({ id: Id.schema }).transform(value => ({ requestId: value.id }));
export const contactPreferenceInput = z.object({ method: z.enum(CONTACT_METHODS), note: z.string().max(800).nullish() });
export const agentContactPreferenceInput = contactPreferenceInput.extend({ id: Id.schema }).transform(({ id, ...input }) => ({ ...input, requestId: id }));

export const templatesQuery = z.object({ deskKey: z.string().max(60).optional() });

export const saveTemplateInput = z.object({
  deskKey: z.string().max(60),
  key: z.string().max(80),
  locale: z.string().max(10),
  title: z.string().max(400),
  body: z.string().max(20_000),
  retired: z.boolean().optional(),
});
