/**
 * The shapes the Survey and Question Bank routes accept, as zod schemas (the editor mirrors
 * them). Shape only: every rule is checked by the commands, which name each refused path.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { BANK_ITEM_TYPES, OWN_ITEM_TYPES, POLARITIES, SURVEY_KINDS } from './domain/content';
import { TEMPLATE_KEYS } from './templates';

const localized = (max: number) => z.record(z.string().min(2).max(12), z.string().max(max));
const elementId = z.string().max(40);
const option = z.object({ id: z.string().max(40), text: localized(500) });

const element = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('bank'), key: z.string().max(80) }),
  z.object({ kind: z.literal('heading'), id: elementId, text: localized(200) }),
  z.object({ kind: z.literal('open'), id: elementId, text: localized(2000), commentFor: z.string().max(80).nullish() }),
  z.object({ kind: z.literal('own'), id: elementId, type: z.enum(OWN_ITEM_TYPES), text: localized(1000), options: z.array(option).max(20).optional() }),
]);

const content = z.object({
  title: localized(200),
  purpose: localized(2000),
  locales: z.array(z.string().min(2).max(12)).max(3),
  elements: z.array(element).max(100),
});

export const empty = z.object({});

export const surveyId = z.object({ surveyId: Id.schema });

export const createSurvey = z.object({
  kind: z.enum(SURVEY_KINDS).nullish(),
  template: z.enum(TEMPLATE_KEYS).nullish(),
  content: content.nullish(),
});

export const saveSurvey = z.object({
  surveyId: Id.schema,
  content,
});

export const bankItem = z.object({
  key: z.string().max(80).nullish(),
  theme: z.string().max(40),
  themeName: localized(200).nullish(),
  type: z.enum(BANK_ITEM_TYPES),
  polarity: z.enum(POLARITIES).nullish(),
  text: localized(1000),
  options: z.array(option).max(20).nullish(),
  active: z.boolean().nullish(),
});
