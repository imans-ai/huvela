<script setup lang="ts">
/**
 * The Reporting section of People settings (`/huvela/settings/people`): the default reporting mode
 * of new relationships (ADR 0016 item 2), stored by `org` and saved with the version the page read.
 * "Unit head": the manager is the head of the person's unit, walking up past a vacancy; "named
 * manager": HR names one on each hire. Changing it never changes relationships already recorded.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useOrgSettings, useSaveReportingMode } from './queries';
import type { ReportingMode } from './types';

const { t } = useI18n();
const settings = useOrgSettings();
const save = useSaveReportingMode();
/** The choice as the radio group holds it; saved as a reporting mode. */
const mode = ref<string>('unit_head');
const saved = ref(false);

watch(() => settings.data, (data) => {
  if (data) mode.value = data.defaultReportingMode;
}, { immediate: true });

const items = computed(() => [
  { value: 'unit_head', label: t('huvela.people.management.settings.modes.unit_head'), description: t('huvela.people.management.settings.modes.unit_head_help') },
  { value: 'explicit', label: t('huvela.people.management.settings.modes.explicit'), description: t('huvela.people.management.settings.modes.explicit_help') },
]);
const chosen = (): ReportingMode => (mode.value === 'explicit' ? 'explicit' : 'unit_head');

async function onSave() {
  const version = settings.data?.version;
  if (version === undefined) return;
  saved.value = false;
  if (await save.run({ defaultReportingMode: chosen() }, { expectedVersion: version })) {
    saved.value = true;
    await settings.refresh();
  }
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.people.management.settings.title')"
      :description="t('huvela.people.management.settings.description')"
    />
    <HuvelaRegion :query="settings">
      <template #default>
        <div class="flex flex-col gap-4">
          <URadioGroup
            v-model="mode"
            :legend="t('huvela.people.management.settings.default_mode')"
            :items="items"
          />
          <div class="flex flex-wrap items-center gap-3">
            <UButton
              :label="t('huvela.people.management.settings.save')"
              color="neutral"
              variant="outline"
              :loading="save.pending"
              @click="onSave"
            />
            <span
              v-if="saved"
              class="text-sm text-muted"
              role="status"
            >
              {{ t('huvela.people.management.settings.saved') }}
            </span>
          </div>
          <p
            v-if="save.message"
            class="text-sm text-error"
            role="alert"
          >
            {{ save.message }}
          </p>
        </div>
      </template>
    </HuvelaRegion>
  </section>
</template>
