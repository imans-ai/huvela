import type { Component } from 'vue';
import type { PermissionCode } from '@imans/app-kit';

interface MyPaySection {
  readonly id: string;
  readonly order: number;
  readonly permissions: readonly PermissionCode[];
  /** Rendered without props; the contributor owns its reads and UI states. */
  readonly component: Component;
}

const sections = new Map<string, MyPaySection>();

export function registerMyPaySection(section: MyPaySection): void {
  sections.set(section.id, Object.freeze({ ...section }));
}

export function myPaySections(): readonly MyPaySection[] {
  return [...sections.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
