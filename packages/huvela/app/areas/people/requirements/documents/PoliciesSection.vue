<script setup lang="ts">
/**
 * The Document policies section of People settings: every document type with the policy in force
 * (the Organization's, else the country pack's default), whom it is about, its data class, whether
 * its expiry is tracked, who uploads it, and what the pack says about it (forbidden, or only with a
 * justification). Editing a type opens its policy form; saving sends the version read.
 */
import { ref } from 'vue';
import { HuvelaRecordsOnlyNotice } from '../../../../kernel/country';
import { HuvelaRegion } from '../../../../kernel/screens';
import PolicyForm from './PolicyForm.vue';
import { useDocumentPolicies } from './queries';
import { type PolicyView, labelOr } from './types';

const { t } = useI18n();
const KEY = 'huvela.people.requirements_documents.policies';
const policies = useDocumentPolicies();
const editing = ref<PolicyView | null>(null);
const formOpen = ref(false);

const name = (policy: PolicyView) => labelOr(key => t(key), policy.labelKey ?? `huvela.documents.types.${policy.type}`, policy.type);
function edit(policy: PolicyView) {
  editing.value = policy;
  formOpen.value = true;
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t(`${KEY}.title`)"
      :description="t(`${KEY}.description`)"
    />
    <HuvelaRegion
      :query="policies"
      :empty="{ icon: 'i-lucide-files', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-3">
          <HuvelaRecordsOnlyNotice
            v-if="data.recordsOnly"
            level="partial"
            :notes="['huvela.pack.generic.people.notes.requirements_records_only']"
          />
          <ul
            role="list"
            class="grid grid-cols-1 gap-3"
          >
            <li
              v-for="policy in data.policies"
              :key="policy.type"
              class="flex flex-col gap-3 rounded-md border border-default bg-default p-4 @3xl:flex-row @3xl:items-center"
            >
              <div class="min-w-0 flex-1">
                <p class="font-medium text-highlighted">
                  {{ name(policy) }}
                </p>
                <p class="mt-1 text-sm text-muted">
                  {{ t(`${KEY}.summary`, { subject: t(`${KEY}.subjects.${policy.subject}`), class: t(`huvela.access.classes.${policy.dataClass}`) }) }}
                  <template v-if="policy.tracksExpiry">
                    · {{ t(`${KEY}.tracks_expiry`) }}
                  </template>
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <UBadge
                  v-if="policy.restriction"
                  :label="t(`${KEY}.restrictions.${policy.restriction}`)"
                  :color="policy.restriction === 'forbidden' ? 'error' : 'warning'"
                  variant="subtle"
                />
                <UBadge
                  :label="t(`${KEY}.sources.${policy.source}`)"
                  color="neutral"
                  variant="outline"
                />
                <UButton
                  :label="t(`${KEY}.edit`)"
                  color="neutral"
                  variant="outline"
                  :disabled="policy.restriction === 'forbidden'"
                  @click="edit(policy)"
                />
              </div>
            </li>
          </ul>
        </div>
      </template>
    </HuvelaRegion>
    <PolicyForm
      v-model:open="formOpen"
      :policy="editing"
      @saved="policies.refresh()"
    />
  </section>
</template>
