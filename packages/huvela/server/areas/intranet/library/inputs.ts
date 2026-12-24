import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { libraryKinds } from './schema';

const file = z.object({ name: z.string().max(255), content: z.string().max(30_000_000) });
export const list = z.object({ folderId: Id.schema.optional(), locale: z.string().max(24).optional(), tab: z.enum(['items', 'articles']).optional() });
export const byId = z.object({ id: Id.schema });
export const folder = z.object({ id: Id.schema.optional(), name: z.string().max(150), parentId: Id.schema.nullable().optional(), audience: z.unknown().optional(), position: z.number().int().optional() });
export const item = z.object({
  id: Id.schema.optional(), folderId: Id.schema.optional(), legalEntityId: Id.schema.optional(), kind: z.enum(libraryKinds).optional(),
  stewardPersonId: Id.schema.nullable().optional(), stewardUnitId: Id.schema.nullable().optional(), audience: z.unknown().optional(), reviewBy: LocalDate.schema.nullable().optional(),
  title: z.string().max(200).optional(), summary: z.string().max(4000).optional(),
  variants: z.array(z.object({ locale: z.string().max(24), title: z.string().max(200), summary: z.string().max(4000) })).max(10).optional(),
  file: file.optional(), display: file.nullable().optional(), thumb: file.nullable().optional(), altText: z.string().max(500).nullable().optional(),
  url: z.string().max(2000).optional(), policyId: Id.schema.optional(),
});
export const move = byId.extend({ folderId: Id.schema });
export const publish = byId.extend({ changeNote: z.string().max(2000).nullish().transform(value => value ?? null) });
