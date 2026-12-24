<script setup lang="ts">
/**
 * Settings → Task templates (ADR 0007): every Task Template with its version in force and each
 * item's owner, deadline relative to the anchor, required evidence and the items it waits for.
 * Read-only: templates are published by the areas that use them; the editor comes with the
 * onboarding design session. A published version never changes, and a Checklist already started
 * keeps the version it started from.
 */
import { profileKeyLabel } from '../../../kernel/access';
import { typeLabel } from '../../../kernel/documents';
import { HuvelaRegion } from '../../../kernel/screens';
import { type EvidenceRequirement, type TemplateItem, dueRuleText, ownerRuleText, taskTitle, templateName, useTaskTemplates } from '../../../kernel/tasks';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.tasks.nav.templates' }],
  permission: 'huvela.tasks.manage',
});

const { t, te } = useI18n();
const format = useTimeFormat();
const templates = useTaskTemplates();

const names = {
  profile: (key: string) => profileKeyLabel(key, t),
  role: (role: string) => (te(`huvela.tasks.roles.${role}`) ? t(`huvela.tasks.roles.${role}`) : t('huvela.tasks.owner_rules.participant')),
};

const empty = computed(() => ({
  icon: 'i-lucide-list-todo',
  title: t('huvela.tasks.templates.empty.title'),
  description: t('huvela.tasks.templates.empty.description'),
}));

const evidenceText = (requirement: EvidenceRequirement) => (requirement.kind === 'document'
  ? t('huvela.tasks.evidence.document', { type: typeLabel(requirement.documentType, t) })
  : t(`huvela.tasks.evidence.${requirement.kind}`));

function waitsFor(item: TemplateItem, items: readonly TemplateItem[]): string {
  return (item.dependsOn ?? []).map(key => taskTitle(items.find(other => other.key === key) ?? { title: key }, t)).join(', ');
}
</script>

<template>
  <ImansPage
    id="huvela-task-templates"
    width="medium"
  >
    <HuvelaRegion
      :query="templates"
      :empty="empty"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <p class="text-sm text-muted">
            {{ t('huvela.tasks.templates.intro') }}
          </p>
          <UCard
            v-for="template in data"
            :key="template.key"
          >
            <div class="flex flex-col gap-4">
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="flex flex-col gap-1">
                  <h2 class="font-heading text-lg font-medium text-highlighted">
                    {{ templateName(template.latest, t) }}
                  </h2>
                  <p class="text-sm text-muted">
                    {{ t('huvela.tasks.templates.version', { number: template.latest.number, date: format.instant(template.latest.publishedAt) }) }}
                  </p>
                  <p class="text-xs text-muted">
                    {{ t('huvela.tasks.templates.code', { code: template.key }) }}
                  </p>
                </div>
                <UBadge
                  :label="t('huvela.tasks.templates.versions', { count: template.versions.length })"
                  color="neutral"
                  variant="subtle"
                />
              </div>
              <p
                v-if="template.latest.note"
                class="text-sm"
              >
                {{ template.latest.note }}
              </p>
              <ol
                class="flex flex-col divide-y divide-default"
                :aria-label="t('huvela.tasks.templates.items_label')"
              >
                <li
                  v-for="item in template.latest.definition.items"
                  :key="item.key"
                  class="flex flex-col gap-1 py-3"
                >
                  <span class="font-medium text-highlighted">{{ taskTitle(item, t) }}</span>
                  <span class="text-sm text-muted">
                    {{ ownerRuleText(item.owner, t, names) }} · {{ dueRuleText(item.due, t) }} · {{ evidenceText(item.evidence) }}
                  </span>
                  <span
                    v-if="(item.dependsOn ?? []).length > 0"
                    class="text-sm text-muted"
                  >
                    {{ t('huvela.tasks.templates.waits_for', { tasks: waitsFor(item, template.latest.definition.items) }) }}
                  </span>
                </li>
              </ol>
              <p class="text-sm text-muted">
                {{ t('huvela.tasks.templates.fallback', { owner: ownerRuleText(template.latest.definition.fallback, t, names) }) }}
              </p>
            </div>
          </UCard>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
