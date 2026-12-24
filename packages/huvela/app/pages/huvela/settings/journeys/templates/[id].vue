<script setup lang="ts">
/**
 * The template editor with the preview (`/huvela/settings/journeys/templates/[id]`): `new` starts a
 * template of the kind named in the query.
 */
import { computed } from 'vue';
import { JOURNEY_KINDS, type JourneyKind, type TemplateDetail, TemplateEditor, useJourneyTemplate } from '../../../../../areas/journeys';
import { HuvelaRegion } from '../../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.journeys.nav.settings', to: '/huvela/settings/journeys' }, { labelKey: 'huvela.journeys.breadcrumbs.template' }],
  permission: 'huvela.journeys.configure',
});

const { t } = useI18n();
const route = useRoute();
const id = computed(() => String(route.params.id));
const creating = computed(() => id.value === 'new');
const kind = computed<JourneyKind>(() => JOURNEY_KINDS.find(value => value === route.query.kind) ?? 'onboarding');
const template = useJourneyTemplate(() => (creating.value ? '' : id.value));

async function saved(detail: TemplateDetail): Promise<void> {
  if (creating.value) {
    await navigateTo(`/huvela/settings/journeys/templates/${detail.id}`, { replace: true });
    return;
  }
  await template.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-settings-journeys-templates-id"
    width="full"
  >
    <TemplateEditor
      v-if="creating"
      :template="null"
      :kind="kind"
      @saved="saved"
    />
    <HuvelaRegion
      v-else
      :query="template"
      :not-found="{ title: t('huvela.journeys.engine.templates.not_found_title'), description: t('huvela.journeys.engine.templates.not_found_description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <ImansPageIntro
            icon="i-lucide-route"
            :title="data.name"
            :description="t(`huvela.journeys.engine.kinds.${data.kind}`)"
          />
          <TemplateEditor
            :template="data"
            :kind="data.kind"
            @saved="saved"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
