/**
 * Pure helpers of the Development Plan screens: a text in the reader's locale, the action kinds a
 * form offers, and the actions grouped under the objective each serves.
 */
import type { ActionView, DevelopmentOptions, LocalizedText, ObjectiveView } from './types';

/** A text in a locale, else `pt-br`, else the first one written. */
export function textIn(text: LocalizedText | null | undefined, locale: string): string {
  if (!text) return '';
  return text[locale] ?? text['pt-br'] ?? Object.values(text)[0] ?? '';
}

/**
 * The action kinds a form offers: the shipped kinds, then each contributed kind whose picker the
 * client knows (`hasPicker`); a contributed kind without one cannot be chosen.
 */
export function offeredKinds(options: DevelopmentOptions | null, hasPicker: (id: string | null) => boolean): DevelopmentOptions['actionKinds'] {
  return (options?.actionKinds ?? []).filter(kind => !kind.contributed || hasPicker(kind.picker));
}

export interface ObjectiveGroup {
  readonly objective: ObjectiveView | null;
  readonly actions: readonly ActionView[];
}

/** The plan's objectives, each with the actions that serve it, then the actions that serve none. */
export function groupByObjective(objectives: readonly ObjectiveView[], actions: readonly ActionView[]): ObjectiveGroup[] {
  const groups: ObjectiveGroup[] = objectives.map(objective => ({ objective, actions: actions.filter(action => action.objectiveId === objective.id) }));
  const known = new Set(objectives.map(objective => objective.id));
  const loose = actions.filter(action => action.objectiveId === null || !known.has(action.objectiveId));
  if (loose.length > 0) groups.push({ objective: null, actions: loose });
  return groups;
}
