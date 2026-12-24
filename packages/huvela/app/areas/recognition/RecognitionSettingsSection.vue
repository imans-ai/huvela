<script setup lang="ts">
/**
 * The recognition section of the engagement settings: the wall on or off, the default preference
 * for people who chose none, the monthly allowance and the Celebration scope; then what settings
 * holders may see, the Organization's monthly totals and the distribution by Company Value, never a
 * count per person, unit or manager; and each country pack's note on the legal basis of
 * Celebrations. Climate's settings page embeds it; until that page is built the wall opens it for
 * `huvela.recognition.configure`.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, watchScreenData } from '../../kernel/screens';
import { labelIn } from './labels';
import { useRecognitionSettings, useSaveSettings } from './queries';
import { CELEBRATION_SCOPES, PREFERENCES } from './types';

const { t, locale } = useI18n();
const toast = useToast();
const settings = useRecognitionSettings();
const save = useSaveSettings();
const formId = 'recognition-settings-form';
const wallOn = ref(true);
const defaultPreference = ref<(typeof PREFERENCES)[number]>('publicly');
const allowance = ref(10);
const celebrationScope = ref<(typeof CELEBRATION_SCOPES)[number]>('establishment');
const formError = ref<string | null>(null);

watchScreenData(() => settings.data, (data) => {
  if (!data) return;
  wallOn.value = data.wallOn;
  defaultPreference.value = data.defaultPreference;
  allowance.value = data.allowance;
  celebrationScope.value = data.celebrationScope;
});

const preferenceItems = computed(() => PREFERENCES.map(value => ({ value, label: t(`huvela.recognition.preferences.show.${value}`) })));
const scopeItems = computed(() => CELEBRATION_SCOPES.map(value => ({ value, label: t(`huvela.recognition.settings.scopes.${value}`) })));

async function onSubmit() {
  const data = settings.data;
  if (!data) return;
  const saved = await save.run({
    wallOn: wallOn.value,
    defaultPreference: PREFERENCES.find(value => value === defaultPreference.value) ?? 'publicly',
    allowance: Number(allowance.value),
    celebrationScope: CELEBRATION_SCOPES.find(value => value === celebrationScope.value) ?? 'establishment',
  }, { expectedVersion: data.version });
  if (!saved) {
    formError.value = save.message ?? null;
    return;
  }
  formError.value = null;
  toast.add({ title: t('huvela.recognition.settings.saved'), color: 'success', icon: 'i-lucide-check' });
  await settings.refresh();
}
</script>

<template>
  <HuvelaRegion :query="settings">
    <template #default="{ data }">
      <div class="flex flex-col gap-8">
        <form
          :id="formId"
          class="flex flex-col gap-4"
          @submit.prevent="onSubmit"
        >
          <ImansFormError
            v-if="formError"
            :message="formError"
          />
          <USwitch
            v-model="wallOn"
            :label="t('huvela.recognition.settings.wall_on')"
            :description="t('huvela.recognition.settings.wall_on_help')"
          />
          <UFormField
            name="defaultPreference"
            :label="t('huvela.recognition.settings.default_preference')"
            :description="t('huvela.recognition.settings.default_preference_help')"
          >
            <USelect
              v-model="defaultPreference"
              :items="preferenceItems"
              class="w-full"
            />
          </UFormField>
          <UFormField
            name="allowance"
            :label="t('huvela.recognition.settings.allowance')"
            :description="t('huvela.recognition.settings.allowance_help')"
          >
            <UInputNumber
              v-model="allowance"
              :min="1"
              :max="50"
            />
          </UFormField>
          <UFormField
            name="celebrationScope"
            :label="t('huvela.recognition.settings.celebration_scope')"
            :description="t('huvela.recognition.settings.celebration_scope_help')"
          >
            <USelect
              v-model="celebrationScope"
              :items="scopeItems"
              class="w-full"
            />
          </UFormField>
          <UButton
            type="submit"
            class="self-start"
            icon="i-lucide-save"
            :label="t('huvela.recognition.settings.save')"
            :loading="save.pending"
          />
        </form>
        <section class="flex flex-col gap-3">
          <ImansSectionHeader
            :title="t('huvela.recognition.settings.totals_title')"
            :description="t('huvela.recognition.settings.totals_help')"
          />
          <ul class="flex flex-col divide-y divide-default">
            <li
              v-for="month in data.months"
              :key="month.month"
              class="flex min-h-11 items-center justify-between gap-3 text-sm"
            >
              <span>{{ month.month }}</span>
              <span class="tabular-nums">{{ month.total }}</span>
            </li>
          </ul>
          <ImansSectionHeader :title="t('huvela.recognition.settings.values_title')" />
          <p
            v-if="data.values.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.recognition.settings.values_none') }}
          </p>
          <ul class="flex flex-col divide-y divide-default">
            <li
              v-for="value in data.values"
              :key="value.code ?? 'none'"
              class="flex min-h-11 items-center justify-between gap-3 text-sm"
            >
              <span>{{ value.code ? (labelIn(value.labels, locale) ?? (value.labelKey ? t(value.labelKey) : value.code)) : t('huvela.recognition.settings.no_value') }}</span>
              <span class="tabular-nums">{{ value.total }}</span>
            </li>
          </ul>
        </section>
        <section
          v-if="data.notes.length > 0"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader :title="t('huvela.recognition.settings.notes_title')" />
          <div
            v-for="note in data.notes"
            :key="note.country"
            class="flex flex-col gap-1 text-sm"
          >
            <p class="font-medium text-highlighted">
              {{ note.legalEntities.join(', ') }}
            </p>
            <p>{{ t(note.birthday.noteKey) }}</p>
            <p>{{ t(note.workAnniversary.noteKey) }}</p>
          </div>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
