/**
 * The pure logic of the Desk and Desk Service editors: the editor state from what the settings
 * routes answer, and the inputs a save sends. A question's text is edited in the reader's data
 * locale and its other locales are kept; options are one per line and keep their codes by position,
 * so a published answer still names the same option.
 */
import { dataLocaleOf } from '../requests/form';
import type { DeskOpener, FormItem, LocalizedText } from '../requests/types';
import type { DeskServiceView, DeskView, ServiceTermsView } from './types';

export const DATA_LOCALES = ['pt-br', 'en', 'es'] as const;
export type DataLocale = (typeof DATA_LOCALES)[number];

export interface QuestionState {
  id: string;
  type: FormItem['type'];
  text: string;
  /** The question's text in the other locales, kept as it was. */
  others: Record<string, string>;
  /** The text shown when it was opened, from another locale when the reader's had none. */
  shown: string;
  required: boolean;
  otherParty: boolean;
  /** One option per line. */
  options: string;
  optionIds: string[];
  /** The options' texts in the other locales, by option code. */
  optionOthers: Record<string, Record<string, string>>;
}

export interface ServiceEditorState {
  code: string;
  labels: Record<DataLocale, string>;
  summaries: Record<DataLocale, string>;
  category: DeskServiceView['category'];
  deskKey: string | undefined;
  dataClass: ServiceTermsView['dataClass'];
  restricted: boolean;
  kiosk: boolean;
  openers: DeskOpener[];
  subjectSees: boolean;
  managerStatus: boolean;
  approval: boolean;
  former: boolean;
  firstResponseDays: string;
  resolutionDays: string;
  questions: QuestionState[];
}

const others = (text: LocalizedText | undefined, locale: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(text ?? {})) if (key !== locale && typeof value === 'string') out[key] = value;
  return out;
};

const pick = (text: LocalizedText | undefined, locale: string): string => text?.[locale] ?? Object.values(text ?? {}).find((value): value is string => typeof value === 'string') ?? '';

function questionOf(item: FormItem, locale: string): QuestionState {
  const options = item.options ?? [];
  const text = pick(item.text, locale);
  return {
    id: item.id,
    type: item.type,
    text,
    others: others(item.text, locale),
    shown: item.text[locale] === undefined ? text : '',
    required: item.required !== false,
    otherParty: item.otherParty === true,
    options: options.map(option => pick(option.text, locale)).join('\n'),
    optionIds: options.map(option => option.id),
    optionOthers: Object.fromEntries(options.map(option => [option.id, others(option.text, locale)])),
  };
}

export function newQuestion(existing: readonly QuestionState[]): QuestionState {
  const taken = new Set(existing.map(item => item.id));
  let number = existing.length + 1;
  while (taken.has(`q${number}`)) number += 1;
  return { id: `q${number}`, type: 'text', text: '', others: {}, shown: '', required: true, otherParty: false, options: '', optionIds: [], optionOthers: {} };
}

const texts = (value: Readonly<Partial<Record<string, string>>> | undefined): Record<DataLocale, string> => ({
  'pt-br': value?.['pt-br'] ?? '',
  'en': value?.en ?? '',
  'es': value?.es ?? '',
});

/** The editor's state for a Service (its draft, else its current terms), or for a new one. */
export function serviceEditorState(service: DeskServiceView | null, readerLocale: string): ServiceEditorState {
  const locale = dataLocaleOf(readerLocale);
  const terms: ServiceTermsView | null = service?.draft ?? service?.current?.terms ?? null;
  return {
    code: service ? service.key.replace(/^services\./, '') : '',
    labels: texts(service?.labels),
    summaries: texts(service?.summaries),
    category: service?.category ?? 'other',
    deskKey: service?.deskKey ?? undefined,
    dataClass: terms?.dataClass ?? 'employment',
    restricted: terms?.restricted ?? false,
    kiosk: terms?.kiosk ?? false,
    openers: [...(terms?.openers ?? ['self', 'agent_on_behalf'])],
    subjectSees: terms?.subjectSees ?? true,
    managerStatus: terms?.managerSees === 'status',
    approval: terms?.approval === 'before_work',
    former: terms?.stages.includes('former') ?? false,
    firstResponseDays: terms?.targets?.firstResponseDays?.toString() ?? '',
    resolutionDays: terms?.targets?.resolutionDays?.toString() ?? '',
    questions: terms ? terms.form.map(item => questionOf(item, locale)) : [newQuestion([])],
  };
}

/** The text per locale: the reader's own when typed; a text shown from another locale and left as it was stays only there. */
const withText = (own: string, kept: Record<string, string>, locale: string, shown = ''): Record<string, string> => {
  const out: Record<string, string> = { ...kept };
  const typed = own.trim();
  if (typed !== '' && !(shown !== '' && typed === shown.trim())) out[locale] = typed;
  return out;
};

/** An option: a line equal to its text in another locale was shown from there, and stays only there. */
function optionOf(id: string, line: string, kept: Record<string, string>, locale: string): { id: string; text: Record<string, string> } {
  return { id, text: withText(line, kept, locale, Object.values(kept).find(value => value === line) ?? '') };
}

/** The terms a draft save sends. */
export function termsOf(state: ServiceEditorState, readerLocale: string): Record<string, unknown> {
  const locale = dataLocaleOf(readerLocale);
  return {
    targets: {
      firstResponseDays: state.firstResponseDays ? Number(state.firstResponseDays) : null,
      resolutionDays: state.resolutionDays ? Number(state.resolutionDays) : null,
    },
    form: state.questions.map((question) => {
      const lines = question.options.split('\n').map(line => line.trim()).filter(line => line !== '');
      const used = new Set<string>();
      const ids = lines.map((_, index) => {
        let id = question.optionIds[index] ?? `option_${index + 1}`;
        let next = index + 1;
        while (used.has(id)) {
          next += 1;
          id = `option_${next}`;
        }
        used.add(id);
        return id;
      });
      return {
        id: question.id,
        type: question.type,
        text: withText(question.text, question.others, locale, question.shown),
        ...(question.required ? {} : { required: false }),
        ...(question.otherParty ? { otherParty: true } : {}),
        ...(question.type === 'text' ? {} : { options: lines.map((line, index) => optionOf(ids[index]!, line, question.optionOthers[ids[index]!] ?? {}, locale)) }),
      };
    }),
    dataClass: state.dataClass,
    restricted: state.restricted,
    kiosk: state.kiosk,
    openers: state.openers,
    subjectSees: state.subjectSees,
    managerSees: state.managerStatus ? 'status' : 'none',
    approval: state.approval ? 'before_work' : 'none',
    stages: state.former ? ['worker', 'former'] : ['worker'],
  };
}

/** The live settings a settings save sends. */
export function settingsOf(state: ServiceEditorState): Record<string, unknown> {
  return { labels: { ...state.labels }, summaries: { ...state.summaries }, category: state.category, deskKey: state.deskKey ?? null };
}

export interface DeskEditorState {
  key: string;
  name: string;
  profiles: string;
  narrow: boolean;
  members: { personId: string; name: string }[];
  leads: { personId: string; name: string }[];
  fallback: boolean;
}

export function deskEditorState(desk: DeskView | null): DeskEditorState {
  return {
    key: desk?.key ?? '',
    name: desk?.name ?? '',
    profiles: (desk?.profiles ?? []).join('\n'),
    narrow: desk ? desk.members !== null : false,
    members: [...(desk?.members ?? [])],
    leads: [...(desk?.leads ?? [])],
    fallback: desk?.fallback ?? false,
  };
}

/** What a Desk save sends. */
export function deskInputOf(state: DeskEditorState): Record<string, unknown> {
  return {
    name: state.name,
    profiles: state.profiles.split(/[\n,]/).map(item => item.trim()).filter(item => item !== ''),
    members: state.narrow ? state.members.map(item => item.personId) : null,
    leads: state.leads.map(item => item.personId),
    fallback: state.fallback,
  };
}
