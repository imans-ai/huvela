<script setup lang="ts">
/**
 * People settings (`/huvela/settings/people`): a frame. Each operation group that owns a setting
 * (field-group policies, document policies and requirements, registration series, Person Code,
 * directory scope and listed kinds, position management, default reporting mode, reasons)
 * contributes a section with `registerPeopleSettingsSection`; this page renders them in order, and
 * the "not available yet" state while there is none.
 */
import { peopleSettingsSections } from '../../../areas/people';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.people.nav.settings' }],
  permission: 'huvela.people.configure',
});

const { t } = useI18n();
const sections = peopleSettingsSections();
</script>

<template>
  <ImansPage
    id="huvela-settings-people"
    width="medium"
  >
    <div
      v-if="sections.length > 0"
      class="flex flex-col gap-8"
    >
      <component
        :is="section.component"
        v-for="section in sections"
        :key="section.id"
      />
    </div>
    <ImansEmptyState
      v-else
      icon="i-lucide-user-cog"
      :heading-level="2"
      :title="t('huvela.people.placeholder.title')"
      :description="t('huvela.people.placeholder.description')"
    />
  </ImansPage>
</template>
