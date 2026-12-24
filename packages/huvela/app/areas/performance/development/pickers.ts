/**
 * The client half of a contributed action kind or objective reference kind: the contributing area
 * registers the picker its server kind names (`picker`), and the action and objective forms draw it
 * to choose the reference. A picker takes `v-model` (the reference, a string) and emits `label`
 * with the text to propose as the action's title. A kind whose picker is not registered cannot be
 * chosen in the form.
 *
 * ```ts
 * registerDevelopmentPicker({ id: 'learning.course_picker', component: CoursePicker });
 * ```
 */
import { type Component, markRaw } from 'vue';

export interface DevelopmentPicker {
  /** The id the server kind names (`learning.course_picker`). */
  readonly id: string;
  readonly component: Component;
}

const pickers = new Map<string, Component>();

/** Registers a picker; registering the same id again replaces it. */
export function registerDevelopmentPicker(picker: DevelopmentPicker): void {
  pickers.set(picker.id, markRaw(picker.component));
}

/** The picker registered under an id, if any. */
export function developmentPicker(id: string | null | undefined): Component | null {
  return id ? pickers.get(id) ?? null : null;
}
