<script setup lang="ts">
/**
 * The field-group policies section of People settings (`/huvela/settings/people`): for each field
 * group, whether the person changes it directly, asks HR, or only HR changes it. A choice the
 * Country Packs of the Organization's Legal Entities do not allow is not offered; a group whose
 * pack requires a supporting document says so. Each change saves at once, with the version read.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useFieldGroupPolicies, useSetFieldGroupPolicy } from './queries';
import type { FieldGroupPolicy, Policy } from './types';

const { t } = useI18n();
const KEY = 'huvela.people.identity_personal_data';
const policies = useFieldGroupPolicies();
const change = useSetFieldGroupPolicy();

const itemsOf = (group: FieldGroupPolicy) => group.allowed.map((policy): { value: Policy; label: string } => ({
  value: policy,
  label: policy === group.defaultPolicy ? t(`${KEY}.settings.default_label`, { policy: t(`${KEY}.policies.${policy}`) }) : t(`${KEY}.policies.${policy}`),
}));
const groups = computed(() => policies.data?.groups ?? []);

async function save(group: FieldGroupPolicy, policy: Policy) {
  if (!policies.data) return;
  if (await change.run({ group: group.group, policy: policy === group.defaultPolicy ? null : policy }, { expectedVersion: policies.data.version })) await policies.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t(`${KEY}.settings.title`)"
      :description="t(`${KEY}.settings.description`)"
    />
    <HuvelaRegion :query="policies">
      <template #default>
        <ul
          role="list"
          class="flex flex-col"
        >
          <li
            v-for="group in groups"
            :key="group.group"
            class="flex flex-col gap-2 border-b border-default py-3 last:border-b-0 @3xl:flex-row @3xl:items-center @3xl:justify-between"
          >
            <div class="flex flex-col">
              <span class="text-highlighted">{{ t(`${KEY}.groups.${group.group}.title`) }}</span>
              <span class="text-sm text-muted">
                {{ t(`${KEY}.classes.${group.dataClass}`) }}<template v-if="group.evidenceRequired"> · {{ t(`${KEY}.settings.evidence_required`) }}</template>
              </span>
            </div>
            <USelect
              :model-value="group.policy"
              :items="itemsOf(group)"
              :aria-label="t(`${KEY}.settings.policy_of`, { group: t(`${KEY}.groups.${group.group}.title`) })"
              :loading="change.pending"
              class="w-full @3xl:w-72"
              @update:model-value="value => save(group, value as Policy)"
            />
          </li>
        </ul>
        <p
          v-if="change.message"
          class="text-sm text-error"
          role="alert"
        >
          {{ change.message }}
        </p>
      </template>
    </HuvelaRegion>
  </section>
</template>
