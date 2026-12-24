import type { Component } from 'vue';
import type { PermissionCode } from '@imans/app-kit';

interface MyBenefitsSection {
  readonly id: string;
  readonly order: number;
  readonly permissions: readonly PermissionCode[];
  readonly component: Component;
}

const sections = new Map<string, MyBenefitsSection>();

export function registerMyBenefitsSection(section: MyBenefitsSection): void {
  sections.set(section.id, Object.freeze({ ...section }));
}

export function myBenefitsSections(): readonly MyBenefitsSection[] {
  return [...sections.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
