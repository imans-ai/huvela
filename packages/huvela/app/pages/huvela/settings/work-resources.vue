<script setup lang="ts">
import { ref } from 'vue';
import { WorkResourceForm, type WorkResourceRow, useWorkResources } from '../../../areas/assets';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.assets.work_access.resources.title' }],
  permission: 'huvela.work_access.configure',
});

const { t } = useI18n();
const rows = useWorkResources({ includeInactive: true });
const selected = ref<WorkResourceRow | null>(null);
const open = ref(false);
function edit(row: WorkResourceRow | null) {
  selected.value = row;
  open.value = true;
}
</script>

<template>
  <ImansPage
    id="huvela-work-resources"
    width="wide"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-key-round"
        :title="t('huvela.assets.work_access.resources.title')"
        :description="t('huvela.assets.work_access.resource_form.intro')"
      />
    </template>
    <div class="flex flex-col gap-4">
      <UButton
        class="self-start"
        :label="t('huvela.assets.work_access.resource_form.create_title')"
        @click="edit(null)"
      />
      <HuvelaRegion
        :query="rows"
        :empty="{ icon: 'i-lucide-key-round', title: t('huvela.assets.work_access.resources.empty'), description: t('huvela.assets.work_access.resource_form.intro') }"
      >
        <template #default="{ data }">
          <ul class="divide-y divide-default">
            <li
              v-for="row in data"
              :key="row.id"
              class="flex min-h-16 flex-wrap items-center justify-between gap-3 py-3"
            >
              <div>
                <p class="font-medium">
                  {{ row.name }}
                </p>
                <p class="text-sm text-muted">
                  {{ t(`huvela.assets.work_access.approvals.${row.approval}`) }}
                </p>
              </div>
              <UButton
                color="neutral"
                variant="outline"
                :label="t('huvela.assets.work_access.resource_form.edit_title')"
                @click="edit(row)"
              />
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </div>
    <WorkResourceForm
      v-model:open="open"
      :resource="selected"
      @saved="rows.refresh()"
    />
  </ImansPage>
</template>
