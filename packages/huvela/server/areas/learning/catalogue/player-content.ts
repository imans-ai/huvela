import { z } from 'zod';
import { Id } from '../../../kernel/ids';

const label = z.string().trim().min(1).max(240);
const code = z.string().regex(/^[a-z][a-z0-9_]{0,79}$/);
const https = z.url({ protocol: /^https$/ }).refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return !url.username && !url.password;
});
const question = z.object({
  id: code, prompt: label, correct: code, feedback: z.string().trim().max(2000).optional(),
  options: z.array(z.object({ id: code, label })).min(2).max(12),
}).refine(({ options, correct }) => new Set(options.map(option => option.id)).size === options.length && options.some(option => option.id === correct));

const content = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), title: label, text: z.string().trim().min(1).max(15000) }),
  z.object({ kind: z.literal('link'), title: label, url: https }),
  z.object({ kind: z.literal('video'), title: label, url: https, allowedHost: z.hostname() }).refine(({ url, allowedHost }) => new URL(url).host === allowedHost),
  z.object({ kind: z.literal('document'), title: label, documentId: Id.schema, versionId: Id.schema }),
  z.object({ kind: z.literal('quiz'), title: label, passMark: z.number().int().min(1).max(100), attempts: z.number().int().min(1).max(20),
    questions: z.array(question).min(1).max(50).refine(questions => new Set(questions.map(entry => entry.id)).size === questions.length),
  }),
]);

export type PlayerContent = z.output<typeof content>;

export function parsePlayerContent(activity: { kind: string; parameters: Record<string, unknown> }) {
  return content.safeParse({ ...activity.parameters, kind: activity.kind });
}

/** Legacy classroom/manual activities may have no player parameters. */
export function playerContent(activity: { kind: string; parameters: Record<string, unknown> }): PlayerContent | null {
  const parsed = parsePlayerContent(activity);
  return parsed.success ? parsed.data : null;
}
