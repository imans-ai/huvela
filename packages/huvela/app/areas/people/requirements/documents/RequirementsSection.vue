<script setup lang="ts">
/**
 * The Document requirements section of People settings: the requirements in force, the country
 * pack's first (each may be held outside Huvela with a reason, never removed), then the
 * Organization's own (added, edited or switched off here). Each row says which document, when it
 * is asked for, under which conditions and whether a missing one blocks the confirmation.
 */
import { ref } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import RequirementForm from './RequirementForm.vue';
import { useDocumentPolicies, useRequirementRules } from './queries';
import { type RequirementRule, type Trigger, labelOr } from './types';

const { t } = useI18n();
const KEY = 'huvela.people.requirements_documents.requirements';
const rules = useRequirementRules();
const policies = useDocumentPolicies();
const editing = ref<RequirementRule | null>(null);
const formOpen = ref(false);

const typeName = (type: string) => {
  const policy = policies.data?.policies.find(item => item.type === type);
  return labelOr(key => t(key), policy?.labelKey ?? `huvela.documents.types.${type}`, type);
};
const triggerText = (trigger: Trigger) => {
  if (trigger.kind === 'every_months') return t(`${KEY}.trigger_text.every_months`, { count: trigger.months }, trigger.months);
  if (trigger.kind === 'before_start' || trigger.kind === 'before_expiry') return t(`${KEY}.trigger_text.${trigger.kind}`, { count: trigger.days }, trigger.days);
  return t(`${KEY}.trigger_text.at_confirmation`);
};
const conditions = (rule: RequirementRule) => (rule.predicates.length === 0
  ? t(`${KEY}.everyone`)
  : rule.predicates.map(predicate => t(`${KEY}.predicates.${predicate.kind}`)).join(' · '));

function edit(rule: RequirementRule | null) {
  editing.value = rule;
  formOpen.value = true;
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t(`${KEY}.title`)"
      :description="t(`${KEY}.description`)"
    >
      <template #actions>
        <UButton
          :label="t(`${KEY}.add`)"
          icon="i-lucide-plus"
          @click="edit(null)"
        />
      </template>
    </ImansSectionHeader>
    <HuvelaRegion
      :query="rules"
      :empty="{ icon: 'i-lucide-list-checks', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }"
    >
      <template #default="{ data }">
        <ul
          role="list"
          class="grid grid-cols-1 gap-3"
        >
          <li
            v-for="rule in data.requirements"
            :key="rule.key"
            class="flex flex-col gap-3 rounded-md border border-default bg-default p-4 @3xl:flex-row @3xl:items-center"
          >
            <div class="min-w-0 flex-1">
              <p class="font-medium text-highlighted">
                {{ typeName(rule.type) }}
              </p>
              <p class="mt-1 text-sm text-muted">
                {{ triggerText(rule.trigger) }} · {{ conditions(rule) }}
              </p>
              <p
                v-if="rule.heldOutside"
                class="mt-1 text-sm text-muted"
              >
                {{ t(`${KEY}.held_outside`, { reason: rule.heldOutside.reason }) }}
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <UBadge
                :label="t(`${KEY}.sources.${rule.source}`)"
                color="neutral"
                variant="outline"
              />
              <UBadge
                :label="t(`${KEY}.severities.${rule.severity}`)"
                :color="rule.severity === 'block' ? 'error' : 'warning'"
                variant="subtle"
              />
              <UBadge
                v-if="!rule.active"
                :label="t(`${KEY}.inactive`)"
                color="neutral"
                variant="subtle"
              />
              <UButton
                :label="t(rule.source === 'pack' ? `${KEY}.hold` : `${KEY}.edit`)"
                color="neutral"
                variant="outline"
                @click="edit(rule)"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <RequirementForm
      v-model:open="formOpen"
      :requirement="editing"
      :policies="policies.data ?? null"
      @saved="rules.refresh()"
    />
  </section>
</template>
