<script setup lang="ts">
/**
 * The Former workers section of People settings (`/huvela/settings/people`): how many days after the
 * last day of a Person's last relationship their record stays in ordinary HR use (final pay, filing
 * corrections) before it is restricted. A default listed for specialist validation. Saves with the
 * version the page read.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, watchScreenData } from '../../../../kernel/screens';
import { useChangePeopleSetting, usePeopleSettings } from '../persons';
import { OPERATIONAL_WINDOW } from './types';

const MIN = 30;
const MAX = 1095;

const { t } = useI18n();
const settings = usePeopleSettings();
const change = useChangePeopleSetting();

const setting = computed(() => settings.data?.find(item => item.key === OPERATIONAL_WINDOW));
const days = ref('');

watchScreenData(() => setting.value?.value, (value) => {
  days.value = typeof value === 'number' ? String(value) : '';
});

const valid = computed(() => {
  const value = Number(days.value);
  return Number.isInteger(value) && value >= MIN && value <= MAX;
});

async function save() {
  const current = setting.value;
  if (!current || !valid.value) return;
  if (await change.run({ key: OPERATIONAL_WINDOW, value: Number(days.value) }, { expectedVersion: current.version })) await settings.refresh();
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.people.identity_lifecycle.settings.title')"
      :description="t('huvela.people.identity_lifecycle.settings.description')"
    />
    <HuvelaRegion :query="settings">
      <template #default>
        <div class="flex flex-col gap-3">
          <div class="flex flex-wrap items-end gap-3">
            <UFormField
              :label="t('huvela.people.identity_lifecycle.settings.operational_window_days')"
              :description="t('huvela.people.identity_lifecycle.settings.operational_window_days_help')"
              :error="valid ? undefined : t('huvela.people.identity_lifecycle.settings.operational_window_days_invalid', { min: MIN, max: MAX })"
            >
              <UInput
                v-model="days"
                type="number"
                :min="MIN"
                :max="MAX"
                class="w-full @3xl:w-40"
              />
            </UFormField>
            <UButton
              :label="t('huvela.people.identity_lifecycle.settings.save')"
              color="neutral"
              variant="outline"
              :disabled="!valid"
              :loading="change.pending"
              @click="save"
            />
          </div>
          <p class="text-sm text-muted">
            {{ t('huvela.people.identity_lifecycle.settings.validation_note') }}
          </p>
          <p
            v-if="change.message"
            class="text-sm text-error"
            role="alert"
          >
            {{ change.message }}
          </p>
        </div>
      </template>
    </HuvelaRegion>
  </section>
</template>
