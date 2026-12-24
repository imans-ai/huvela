/**
 * The pure rules of a Desk Service (ADR 0091): what its terms may hold, what publication refuses,
 * the form it publishes on the questionnaire engine, and who may open it.
 *
 * A Desk Service has two parts. Its **terms** become an immutable Service Version when published
 * and are pinned on each Service Request: the form (text and choice items in this release; an item
 * may be marked "other party"), the Data Class, `restricted`, the openers, whether the subject of
 * an "about" request sees it, whether the line manager sees its status, approval before work and
 * the Actor Stages. Its **settings** are live: labels, summaries and keywords per data locale, the
 * category, the default Desk, featured and order, and an Audience that narrows.
 */
import { Id } from '../../../../kernel/ids';
import { LABEL_LOCALES, type LabelLocale, SERVICE_CATEGORIES, SERVICE_STAGES, type ServiceCategory, type ServiceLabels, type ServiceStage, cleanLabels } from './catalog';

/** A Desk Service's own part of its key: `services.<code>`. */
const CODE = /^[a-z][a-z0-9_]{0,39}$/;
const ITEM_ID = /^[a-z][a-z0-9_]{0,39}$/;

export const DESK_SERVICE_PREFIX = 'services.';

/**
 * Who may open a Service Request of the Service: the person for themself, a Desk Agent on a
 * person's behalf, a manager on a report's behalf, a manager about a report (the manager is the
 * requester), or agents only.
 */
export const DESK_OPENERS = ['self', 'agent_on_behalf', 'manager_on_behalf', 'manager_about', 'agent_only'] as const;
export type DeskOpener = (typeof DESK_OPENERS)[number];

/** The Data Classes a Service may declare (ADR 0091): never `health_clinical`, `protected` or `whistleblowing_identity`. */
export const SERVICE_DATA_CLASSES = ['employment', 'personal_identity', 'compensation', 'payroll_financial', 'time', 'health_occupational', 'disciplinary'] as const;
export type ServiceDataClass = (typeof SERVICE_DATA_CLASSES)[number];

export const MANAGER_SEES = ['none', 'status'] as const;
export type ManagerSees = (typeof MANAGER_SEES)[number];

export const SERVICE_APPROVALS = ['none', 'before_work'] as const;
export type ServiceApproval = (typeof SERVICE_APPROVALS)[number];

/** The item types of this release (text and choice items first). */
export const FORM_ITEM_TYPES = ['text', 'single_choice', 'multi_choice'] as const;
export type FormItemType = (typeof FORM_ITEM_TYPES)[number];

/** The highest order a Desk Service may be given inside its category, as for a Linked Service. */
export const MAX_SERVICE_ORDER = 9999;
export const MAX_FORM_ITEMS = 30;
export const MAX_OPTIONS = 20;
export const MAX_ITEM_TEXT = 300;
export const MAX_ANSWER_TEXT = 5000;
export const MAX_KEYWORDS = 20;
export const MAX_KEYWORD = 40;
export const MAX_SUMMARY = 300;

/** Text in the data locales. */
export type LocalizedText = Partial<Record<LabelLocale, string>>;

export interface FormOption {
  readonly id: string;
  readonly text: LocalizedText;
}

export interface FormItem {
  readonly id: string;
  readonly type: FormItemType;
  readonly text: LocalizedText;
  readonly help?: LocalizedText;
  /** Default `true`. */
  readonly required?: boolean;
  /** For a text item: at most this many characters (default 5,000). */
  readonly maxLength?: number;
  readonly options?: readonly FormOption[];
  /** The answer names someone else (a colleague, a manager): the requester lens never returns it. */
  readonly otherParty?: boolean;
}

export interface ServiceTerms {
  readonly kiosk?: boolean;
  readonly attachments?: { readonly maxFiles: number; readonly maxBytes: number };
  readonly issue?: 'none' | 'agent' | 'automatic';
  readonly letterTemplates?: Partial<Record<LabelLocale, { readonly templateId: Id; readonly versionId: Id }>>;
  readonly targets?: { readonly firstResponseDays: number | null; readonly resolutionDays: number | null };
  readonly form: readonly FormItem[];
  readonly dataClass: ServiceDataClass;
  readonly restricted: boolean;
  readonly openers: readonly DeskOpener[];
  /** For `manager_about`: whether the report the request is about sees it. */
  readonly subjectSees: boolean;
  readonly managerSees: ManagerSees;
  readonly approval: ServiceApproval;
  readonly stages: readonly ServiceStage[];
}

export interface ServiceSettingsValues {
  readonly labels: ServiceLabels;
  readonly summaries: ServiceLabels;
  readonly keywords: Partial<Record<LabelLocale, readonly string[]>>;
  readonly category: ServiceCategory;
}

export interface TermsProblem {
  readonly rule: string;
  readonly field: readonly (string | number)[];
  readonly params?: Readonly<Record<string, string | number>>;
}

/** The full key of a Desk Service code, or `null` for a malformed code. */
export function deskServiceKey(code: string): string | null {
  return CODE.test(code) ? `${DESK_SERVICE_PREFIX}${code}` : null;
}

/** Whether a key names a Desk Service (`services.<code>`) rather than a Linked Service. */
export function isDeskServiceKey(key: string): boolean {
  return key.startsWith(DESK_SERVICE_PREFIX) && CODE.test(key.slice(DESK_SERVICE_PREFIX.length));
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Text per data locale, trimmed, at least one locale. */
function localized(value: unknown, field: readonly (string | number)[], max: number): LocalizedText | TermsProblem {
  if (!isRecord(value)) return { rule: 'text_required', field };
  const out: LocalizedText = {};
  for (const [locale, text] of Object.entries(value)) {
    if (!(LABEL_LOCALES as readonly string[]).includes(locale)) return { rule: 'unknown_locale', field: [...field, locale] };
    if (text === null || text === undefined) continue;
    if (typeof text !== 'string') return { rule: 'text_required', field: [...field, locale] };
    const clean = text.trim();
    if (clean === '') continue;
    if ([...clean].length > max) return { rule: 'text_too_long', field: [...field, locale], params: { max } };
    out[locale as LabelLocale] = clean;
  }
  if (Object.keys(out).length === 0) return { rule: 'text_required', field };
  return out;
}

const isProblem = (value: unknown): value is TermsProblem => isRecord(value) && typeof value.rule === 'string' && Array.isArray(value.field);

function checkItem(value: unknown, index: number, seen: Set<string>): FormItem | TermsProblem {
  const field = ['form', index];
  if (!isRecord(value)) return { rule: 'form_item', field };
  if (typeof value.id !== 'string' || !ITEM_ID.test(value.id)) return { rule: 'item_id', field: [...field, 'id'] };
  if (seen.has(value.id)) return { rule: 'item_id_taken', field: [...field, 'id'] };
  seen.add(value.id);
  if (!(FORM_ITEM_TYPES as readonly unknown[]).includes(value.type)) return { rule: 'item_type', field: [...field, 'type'] };
  const type = value.type as FormItemType;
  const text = localized(value.text, [...field, 'text'], MAX_ITEM_TEXT);
  if (isProblem(text)) return text;
  const item: { -readonly [K in keyof FormItem]: FormItem[K] } = { id: value.id, type, text };
  if (value.help !== undefined && value.help !== null) {
    const help = localized(value.help, [...field, 'help'], MAX_ITEM_TEXT);
    if (isProblem(help)) return help;
    item.help = help;
  }
  if (value.required !== undefined && typeof value.required !== 'boolean') return { rule: 'item_flag', field: [...field, 'required'] };
  if (value.required === false) item.required = false;
  if (value.otherParty !== undefined && typeof value.otherParty !== 'boolean') return { rule: 'item_flag', field: [...field, 'otherParty'] };
  if (value.otherParty === true) item.otherParty = true;
  if (type === 'text') {
    if (value.options !== undefined) return { rule: 'options_on_text', field: [...field, 'options'] };
    if (value.maxLength !== undefined) {
      if (typeof value.maxLength !== 'number' || !Number.isInteger(value.maxLength) || value.maxLength < 1 || value.maxLength > MAX_ANSWER_TEXT) {
        return { rule: 'max_length', field: [...field, 'maxLength'], params: { max: MAX_ANSWER_TEXT } };
      }
      item.maxLength = value.maxLength;
    }
    return item;
  }
  if (!Array.isArray(value.options) || value.options.length < 2) return { rule: 'options_required', field: [...field, 'options'] };
  if (value.options.length > MAX_OPTIONS) return { rule: 'too_many', field: [...field, 'options'], params: { max: MAX_OPTIONS } };
  const ids = new Set<string>();
  const options: FormOption[] = [];
  for (const [position, option] of value.options.entries()) {
    const at = [...field, 'options', position];
    if (!isRecord(option) || typeof option.id !== 'string' || !ITEM_ID.test(option.id) || ids.has(option.id)) return { rule: 'option_id', field: [...at, 'id'] };
    ids.add(option.id);
    const optionText = localized(option.text, [...at, 'text'], MAX_ITEM_TEXT);
    if (isProblem(optionText)) return optionText;
    options.push({ id: option.id, text: optionText });
  }
  item.options = options;
  return item;
}

function oneOf<T extends string>(list: readonly T[], value: unknown, fallback: T): T | null {
  if (value === undefined) return fallback;
  return (list as readonly unknown[]).includes(value) ? value as T : null;
}

/** The terms of a draft, cleaned, or the first problem. Publication rules are `publicationProblems`'s. */
export function checkTerms(input: unknown): ServiceTerms | TermsProblem {
  if (!isRecord(input)) return { rule: 'terms_required', field: [] };
  if (!Array.isArray(input.form) || input.form.length === 0) return { rule: 'form_required', field: ['form'] };
  if (input.form.length > MAX_FORM_ITEMS) return { rule: 'too_many', field: ['form'], params: { max: MAX_FORM_ITEMS } };
  const seen = new Set<string>();
  const form: FormItem[] = [];
  for (const [index, entry] of input.form.entries()) {
    const item = checkItem(entry, index, seen);
    if (isProblem(item)) return item;
    form.push(item);
  }
  const dataClass = oneOf(SERVICE_DATA_CLASSES, input.dataClass, 'employment');
  if (dataClass === null) return { rule: 'data_class', field: ['dataClass'] };
  if (input.restricted !== undefined && typeof input.restricted !== 'boolean') return { rule: 'flag', field: ['restricted'] };
  if (input.kiosk !== undefined && typeof input.kiosk !== 'boolean') return { rule: 'flag', field: ['kiosk'] };
  const openers = input.openers ?? ['self'];
  if (!Array.isArray(openers) || openers.length === 0 || !openers.every(item => (DESK_OPENERS as readonly unknown[]).includes(item))) return { rule: 'openers', field: ['openers'] };
  if (input.subjectSees !== undefined && typeof input.subjectSees !== 'boolean') return { rule: 'flag', field: ['subjectSees'] };
  const managerSees = oneOf(MANAGER_SEES, input.managerSees, 'none');
  if (managerSees === null) return { rule: 'manager_sees', field: ['managerSees'] };
  const approval = oneOf(SERVICE_APPROVALS, input.approval, 'none');
  if (approval === null) return { rule: 'approval', field: ['approval'] };
  const stages = input.stages ?? ['worker'];
  if (!Array.isArray(stages) || stages.length === 0 || !stages.every(item => (SERVICE_STAGES as readonly unknown[]).includes(item))) return { rule: 'stages', field: ['stages'] };
  const chosen = new Set(openers as DeskOpener[]);
  const targets = input.targets;
  if (targets !== undefined && !isRecord(targets)) return { rule: 'target_days', field: ['targets'] };
  const firstResponseDays = targets?.firstResponseDays ?? null;
  const resolutionDays = targets?.resolutionDays ?? null;
  const validDays = (value: unknown): value is number | null => value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 60);
  if (!validDays(firstResponseDays)) return { rule: 'target_days', field: ['targets', 'firstResponseDays'] };
  if (!validDays(resolutionDays)) return { rule: 'target_days', field: ['targets', 'resolutionDays'] };
  const attachments = input.attachments;
  const bounded = (value: unknown, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= max;
  if (attachments !== undefined && (!isRecord(attachments) || !bounded(attachments.maxFiles, 5) || !bounded(attachments.maxBytes, 10 * 1024 * 1024))) {
    return { rule: 'attachment_limit', field: ['attachments'] };
  }
  const issue = oneOf(['none', 'agent', 'automatic'] as const, input.issue, 'none');
  if (issue === null) return { rule: 'issue_mode', field: ['issue'] };
  const letterTemplates: NonNullable<ServiceTerms['letterTemplates']> = {};
  if (input.letterTemplates !== undefined) {
    if (!isRecord(input.letterTemplates)) return { rule: 'letter_template', field: ['letterTemplates'] };
    for (const [locale, reference] of Object.entries(input.letterTemplates)) {
      if (!(LABEL_LOCALES as readonly string[]).includes(locale) || !isRecord(reference)) return { rule: 'letter_template', field: ['letterTemplates', locale] };
      const templateId = Id.schema.safeParse(reference.templateId);
      const versionId = Id.schema.safeParse(reference.versionId);
      if (!templateId.success || !versionId.success) return { rule: 'letter_template', field: ['letterTemplates', locale] };
      letterTemplates[locale as LabelLocale] = { templateId: templateId.data, versionId: versionId.data };
    }
  }
  return {
    ...(input.kiosk === true ? { kiosk: true } : {}),
    ...(attachments ? { attachments: { maxFiles: attachments.maxFiles as number, maxBytes: attachments.maxBytes as number } } : {}),
    ...(issue === 'none' ? {} : { issue, letterTemplates }),
    ...(targets ? { targets: { firstResponseDays, resolutionDays } } : {}),
    form,
    dataClass,
    restricted: input.restricted === true,
    openers: DESK_OPENERS.filter(item => chosen.has(item)),
    subjectSees: input.subjectSees !== false,
    managerSees,
    approval,
    stages: SERVICE_STAGES.filter(item => (stages as readonly string[]).includes(item)),
  };
}

/**
 * What publication refuses: a status for the manager unless the class is `employment` and the
 * Service is not restricted; a manager's request on a report's behalf on a restricted Service; a
 * restricted Service routed to a Desk without a member list; and a Service with no label.
 */
export function publicationProblems(terms: ServiceTerms, context: { readonly labels: ServiceLabels; readonly desk: { readonly hasMemberList: boolean } | null }): TermsProblem | null {
  if (Object.keys(context.labels).length === 0) return { rule: 'label_required', field: ['labels'] };
  if (context.desk === null) return { rule: 'desk_required', field: ['deskKey'] };
  if (terms.managerSees === 'status' && (terms.dataClass !== 'employment' || terms.restricted)) return { rule: 'manager_status_not_allowed', field: ['managerSees'] };
  if (terms.restricted && terms.openers.includes('manager_on_behalf')) return { rule: 'restricted_manager_on_behalf', field: ['openers'] };
  if (terms.issue === 'automatic' && (terms.restricted || terms.approval !== 'none')) return { rule: 'automatic_issue_not_allowed', field: ['issue'] };
  if (terms.issue && terms.issue !== 'none' && Object.keys(terms.letterTemplates ?? {}).length === 0) return { rule: 'letter_template', field: ['letterTemplates'] };
  if (terms.restricted && !context.desk.hasMemberList) return { rule: 'restricted_needs_member_list', field: ['deskKey'] };
  if (terms.kiosk && !kioskAllowed(terms)) return { rule: 'kiosk_not_allowed', field: ['kiosk'] };
  return null;
}

/** Shared-device allow-list, checked again on every use. */
export function kioskAllowed(terms: ServiceTerms): boolean {
  return terms.kiosk === true && !terms.restricted && terms.dataClass === 'employment'
    && terms.openers.includes('self') && terms.stages.includes('worker') && !terms.attachments
    && !terms.form.some(item => item.otherParty);
}

/** The live settings, cleaned, or the first problem. */
export function checkSettings(input: { readonly labels?: unknown; readonly summaries?: unknown; readonly keywords?: unknown; readonly category?: unknown }): ServiceSettingsValues | TermsProblem {
  const labels = cleanLabels(isRecord(input.labels) ? input.labels : {});
  if ('problem' in labels) return { rule: labels.problem, field: ['labels', labels.locale] };
  const summaries: ServiceLabels = {};
  if (input.summaries !== undefined && input.summaries !== null) {
    if (!isRecord(input.summaries)) return { rule: 'text_required', field: ['summaries'] };
    for (const [locale, text] of Object.entries(input.summaries)) {
      if (!(LABEL_LOCALES as readonly string[]).includes(locale)) return { rule: 'unknown_locale', field: ['summaries', locale] };
      if (text === null || text === undefined || text === '') continue;
      if (typeof text !== 'string') return { rule: 'text_required', field: ['summaries', locale] };
      const clean = text.trim();
      if ([...clean].length > MAX_SUMMARY) return { rule: 'text_too_long', field: ['summaries', locale], params: { max: MAX_SUMMARY } };
      if (clean !== '') summaries[locale as LabelLocale] = clean;
    }
  }
  const keywords: Partial<Record<LabelLocale, readonly string[]>> = {};
  if (input.keywords !== undefined && input.keywords !== null) {
    if (!isRecord(input.keywords)) return { rule: 'keywords', field: ['keywords'] };
    for (const [locale, list] of Object.entries(input.keywords)) {
      if (!(LABEL_LOCALES as readonly string[]).includes(locale)) return { rule: 'unknown_locale', field: ['keywords', locale] };
      if (!Array.isArray(list) || !list.every(word => typeof word === 'string')) return { rule: 'keywords', field: ['keywords', locale] };
      const words = [...new Set((list as string[]).map(word => word.trim()).filter(word => word !== ''))];
      if (words.length > MAX_KEYWORDS || words.some(word => [...word].length > MAX_KEYWORD)) return { rule: 'keywords', field: ['keywords', locale], params: { max: MAX_KEYWORDS } };
      if (words.length > 0) keywords[locale as LabelLocale] = words;
    }
  }
  const category = oneOf(SERVICE_CATEGORIES, input.category ?? undefined, 'other');
  if (category === null) return { rule: 'unknown_category', field: ['category'] };
  return { labels: labels.labels, summaries, keywords, category };
}

export const isTermsProblem = (value: unknown): value is TermsProblem => isProblem(value);

/** The questionnaire definition a Service Version publishes: one Questionnaire per version, so a version never evolves another. */
export function questionnaireDefinition(code: string, number: number, labels: ServiceLabels, form: readonly FormItem[]): unknown {
  return {
    key: `services.${code}_v${number}`,
    title: labels,
    items: form.map(item => ({
      id: item.id,
      type: item.type,
      text: item.text,
      ...(item.help ? { help: item.help } : {}),
      ...(item.required === false ? { required: false } : {}),
      ...(item.type === 'text' ? { maxLength: item.maxLength ?? MAX_ANSWER_TEXT } : {}),
      ...(item.options ? { options: item.options.map(option => ({ id: option.id, text: option.text })) } : {}),
    })),
  };
}

/** What a viewer may do with a published Service: open it for themself, as a manager, or not at all from the catalogue. */
export function catalogueOpeners(terms: Pick<ServiceTerms, 'openers' | 'stages'>, viewer: { readonly stage: 'pre_hire' | 'worker' | 'former' | null; readonly manages: boolean }): boolean {
  if (viewer.stage === null || viewer.stage === 'pre_hire' || !terms.stages.includes(viewer.stage)) return false;
  if (terms.openers.includes('self')) return true;
  return viewer.manages && viewer.stage === 'worker' && (terms.openers.includes('manager_about') || terms.openers.includes('manager_on_behalf'));
}
