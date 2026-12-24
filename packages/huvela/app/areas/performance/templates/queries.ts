/**
 * The `templates` group's reads and commands for the screens: one composable per route of
 * `/api/huvela/ui/performance/templates`, `rating-scales` and `programmes`.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import type { FormView, LocalizedText, Relation } from '../reviews/types';
import type { ProgrammeBody, ProgrammeOptions, ProgrammeState, ProgrammeView, RatingScaleView, TemplateDefinition, TemplateRowView, TemplateView } from './types';

const BASE = '/api/huvela/ui/performance';
const id = (value: MaybeRefOrGetter<string>) => encodeURIComponent(toValue(value));

/** Every template, by code. */
export function useTemplates(): HuvelaQuery<TemplateRowView[]> {
  return useHuvelaQuery<TemplateRowView[]>(`${BASE}/templates`, { isEmpty: rows => rows.length === 0 });
}

/** One template with its draft, its problems and its versions. */
export function useTemplate(templateId: MaybeRefOrGetter<string>): HuvelaQuery<TemplateView> {
  return useHuvelaQuery<TemplateView>(() => `${BASE}/templates/${id(templateId)}`);
}

/** The form one Relation would answer on the template's draft, with a sample competency. */
export function useFormPreview(templateId: MaybeRefOrGetter<string>, relation: MaybeRefOrGetter<Relation>): HuvelaQuery<FormView | null> {
  return useHuvelaQuery<FormView | null>(() => `${BASE}/templates/${id(templateId)}/preview`, { query: () => ({ relation: toValue(relation) }) });
}

/** Every Rating Scale version, by family. */
export function useRatingScales(): HuvelaQuery<RatingScaleView[]> {
  return useHuvelaQuery<RatingScaleView[]>(`${BASE}/rating-scales`, { isEmpty: rows => rows.length === 0 });
}

export interface TemplateDraftBody {
  readonly code: string;
  readonly name: LocalizedText;
  readonly description?: LocalizedText | null;
  readonly definition: TemplateDefinition;
}

export interface RatingScaleBody {
  readonly family: string;
  readonly name: LocalizedText;
  readonly labels: readonly { readonly code: string; readonly name: LocalizedText; readonly from: string }[];
  readonly comparableWithPrevious?: boolean;
}

/** Every template command the screens send. */
export function useTemplateCommands(templateId: MaybeRefOrGetter<string> = '') {
  return {
    create: useHuvelaCommand<TemplateDraftBody, TemplateView>('POST', `${BASE}/templates`),
    change: useHuvelaCommand<TemplateDraftBody, TemplateView>('PATCH', () => `${BASE}/templates/${id(templateId)}`),
    publish: useHuvelaCommand<Record<string, never>, TemplateView>('POST', () => `${BASE}/templates/${id(templateId)}/publish`),
    publishScale: useHuvelaCommand<RatingScaleBody, RatingScaleView>('POST', `${BASE}/rating-scales`),
  };
}

/** Every Review Programme, by name, with the reviews it enrolled. */
export function useProgrammes(): HuvelaQuery<ProgrammeView[]> {
  return useHuvelaQuery<ProgrammeView[]>(`${BASE}/programmes`, { isEmpty: rows => rows.length === 0 });
}

/** What a programme form offers: the anchors, the packs' presets and the templates. */
export function useProgrammeOptions(): HuvelaQuery<ProgrammeOptions> {
  return useHuvelaQuery<ProgrammeOptions>(`${BASE}/programmes/options`);
}

/** Every programme command the screens send; `programmeId` names the programme changed. */
export function useProgrammeCommands(programmeId: MaybeRefOrGetter<string> = '') {
  return {
    create: useHuvelaCommand<ProgrammeBody, ProgrammeView>('POST', `${BASE}/programmes`),
    change: useHuvelaCommand<ProgrammeBody, ProgrammeView>('PATCH', () => `${BASE}/programmes/${id(programmeId)}`),
    setState: useHuvelaCommand<{ readonly state: ProgrammeState }, ProgrammeView>('POST', () => `${BASE}/programmes/${id(programmeId)}/state`),
  };
}
