/**
 * The sections of For me › My privacy beyond the Directory's publication choices: a registry other
 * groups contribute to (Voluntary Self-identification is one), so the page is a frame and never
 * edited by them. Ids are `<group>.<name>`; registering an id again replaces it; order by `order`,
 * then registration.
 */
import type { Component } from 'vue';

export interface PrivacySection {
  readonly id: string;
  readonly labelKey: string;
  readonly order?: number;
  /** Rendered with no props; it reads what it needs through its own group's composables. */
  readonly component: Component;
}

const sections = new Map<string, PrivacySection>();

export function registerPrivacySection(section: PrivacySection): void {
  if (!/^[a-z][a-z0-9-]*\.[a-z][a-z0-9_-]*$/.test(section.id)) throw new Error(`My privacy: section id ${section.id} must be <group>.<name>`);
  sections.set(section.id, Object.freeze({ ...section }));
}

export function privacySections(): readonly PrivacySection[] {
  const position = [...sections.keys()];
  return [...sections.values()].sort((a, b) => (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY) || position.indexOf(a.id) - position.indexOf(b.id));
}
