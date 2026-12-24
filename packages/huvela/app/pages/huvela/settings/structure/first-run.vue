<script setup lang="ts">
/**
 * The first run (ADR 0004): one screen that creates a single-site company's Legal Entity and head
 * office. Once a Legal Entity exists it says so and points to the Legal Entities page.
 */
import { HuvelaRegion } from '../../../../kernel/screens';
import { FirstRunForm, useStructureStatus } from '../../../../kernel/structure';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' },
    { labelKey: 'huvela.structure.nav.legal_entities', to: '/huvela/settings/structure' },
    { labelKey: 'huvela.structure.first_run.title' },
  ],
  permission: 'huvela.structure.manage',
});

const { t } = useI18n();
const status = useStructureStatus();

async function finished() {
  await navigateTo('/huvela/settings/structure');
}
</script>

<template>
  <ImansPage
    id="huvela-structure-first-run"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-building-2"
        :title="t('huvela.structure.first_run.title')"
        :description="t('huvela.structure.first_run.intro')"
      />
    </template>
    <HuvelaRegion :query="status">
      <template #default="{ data }">
        <FirstRunForm
          v-if="data.needsFirstRun"
          @done="finished"
        />
        <ImansEmptyState
          v-else
          icon="i-lucide-circle-check"
          :heading-level="2"
          :title="t('huvela.structure.first_run.done.title')"
          :description="t('huvela.structure.first_run.done.description')"
          :action-label="t('huvela.structure.first_run.done.action')"
          action-to="/huvela/settings/structure"
          action-icon="i-lucide-arrow-right"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
