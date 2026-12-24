<script setup lang="ts">
/**
 * Settings → Document templates: texts with Merge Fields from which Huvela generates Documents, each
 * with its version in force. An owner creates one; a change is always a new version.
 */
import { computed, ref } from 'vue';
import { TemplateForm, type TemplateDetail, useTemplates } from '../../../../kernel/documents';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.acceptance.nav.templates' }],
  permission: 'huvela.templates.manage',
});

const { t } = useI18n();
const format = useImansFormat();
const templates = useTemplates();
const formOpen = ref(false);

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.acceptance.templates.columns.name') },
  { accessorKey: 'code', header: t('huvela.acceptance.templates.columns.code') },
  { accessorKey: 'current', header: t('huvela.acceptance.templates.columns.version') },
  { id: 'actions', header: '' },
]);

function saved(template: TemplateDetail) {
  void navigateTo(`/huvela/settings/document-templates/${template.id}`);
}
</script>

<template>
  <ImansPage
    id="huvela-document-templates"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-file-code"
        :title="t('huvela.acceptance.nav.templates')"
        :description="t('huvela.acceptance.templates.intro')"
      />
    </template>
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            :label="t('huvela.acceptance.templates.new')"
            icon="i-lucide-plus"
            color="primary"
            @click="formOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="templates"
      :empty="{ icon: 'i-lucide-file-code', title: t('huvela.acceptance.templates.empty.title'), description: t('huvela.acceptance.templates.empty.description') }"
    >
      <template #default="{ data }">
        <UTable
          :data="[...data]"
          :columns="columns"
          :caption="t('huvela.acceptance.nav.templates')"
        >
          <template #name-cell="{ row }">
            <span class="font-medium text-highlighted">
              {{ row.original.name }}
            </span>
          </template>
          <template #code-cell="{ row }">
            <code>{{ row.original.code }}</code>
          </template>
          <template #current-cell="{ row }">
            <template v-if="row.original.current">
              {{ t('huvela.acceptance.templates.version', { number: row.original.current.number }) }} · {{ format.date(row.original.current.publishedAt) }}
            </template>
          </template>
          <template #actions-cell="{ row }">
            <div class="flex justify-end">
              <UButton
                :label="t('huvela.acceptance.templates.details')"
                :aria-label="t('huvela.acceptance.templates.details_named', { name: row.original.name })"
                :to="`/huvela/settings/document-templates/${row.original.id}`"
                color="neutral"
                variant="outline"
              />
            </div>
          </template>
        </UTable>
      </template>
    </HuvelaRegion>
    <TemplateForm
      v-model:open="formOpen"
      @saved="saved"
    />
  </ImansPage>
</template>
