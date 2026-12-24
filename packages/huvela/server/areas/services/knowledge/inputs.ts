import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { ARTICLE_READERS, ARTICLE_STAGES } from './content';

const key = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,79}$/);
const locale = z.string().max(35);
const edition = z.object({ key, locale });
export const published = z.object({ locale: locale.optional(), relationshipId: Id.schema.optional(), serviceKey: z.string().max(120).optional(), after: key.optional(), limit: z.coerce.number().int().min(1).max(100).optional() });
export const detail = published.extend({ key });
export const manage = z.object({ key: key.optional(), after: key.optional(), limit: z.coerce.number().int().min(1).max(100).optional() });
export const draft = edition.extend({ desk: z.string().max(80).optional(), title: z.string().max(160), summary: z.string().max(200), body: z.string().max(30_000), changeNote: z.string().max(500).optional(), keywords: z.array(z.string().max(80)).max(20).optional() });
export const submit = edition;
export const publish = edition.extend({ reviewBy: LocalDate.schema, validUntil: LocalDate.schema.nullish() });
export const retire = z.object({ key });
export const settings = retire.extend({ desk: z.string().max(80).optional(), stewardId: Id.schema.nullish(), category: z.string().max(80).nullish(), readers: z.enum(ARTICLE_READERS).optional(), stages: z.array(z.enum(ARTICLE_STAGES)).min(1).max(3).optional(), serviceKeys: z.array(z.string().max(120)).max(30).optional(), policyIds: z.array(Id.schema).max(30).optional(), featured: z.boolean().optional(), audience: z.unknown().optional() });
export const answered = edition.extend({ versionId: Id.schema });
export const feedback = answered.extend({ helpful: z.boolean(), comment: z.string().max(1000).optional() });
