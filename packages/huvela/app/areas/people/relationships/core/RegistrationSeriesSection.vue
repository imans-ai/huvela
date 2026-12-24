<script setup lang="ts">
/**
 * The Employment relationships section of People settings (`/huvela/settings/people`): the format of
 * each Legal Entity's Registration Series (literal text around `{seq}` or `{seq:6}`, which pads the
 * sequence to six digits) with a preview, and how many days before a fixed term, trial or
 * internship ends it shows on the "terms ending" worklist. Each change saves with the version the
 * page read; the series itself continues above any number typed or imported.
 */
import { computed, ref } from 'vue';
import { useStructureChoices } from '../../../../kernel/structure';
import { HuvelaRegion, watchScreenData } from '../../../../kernel/screens';
import { useChangePeopleSetting, usePeopleSettings } from '../../identity/persons';
import { REGISTRATION_FORMATS, TERM_ENDING_LEAD_DAYS } from './types';

const DEFAULT_FORMAT = '{seq:6}';
/** The placeholders, passed as parameters so the copy never holds braces of its own. */
const TOKENS = { token: '{seq}', padded: '{seq:6}' };
const SEQ = /\{seq(?::(\d{1,2}))?\}/g;

const { t } = useI18n();
const settings = usePeopleSettings();
const choices = useStructureChoices();
const change = useChangePeopleSetting();

const settingOf = (key: string) => settings.data?.find(item => item.key === key);
const stored = computed(() => (settingOf(REGISTRATION_FORMATS)?.value ?? {}) as Readonly<Record<string, string>>);
/** One row per Legal Entity in use, with the format being edited. */
const rows = ref<{ id: string; name: string; format: string }[]>([]);
const leadDays = ref('');

watchScreenData(() => [settings.data, choices.data] as const, ([, structure]) => {
  rows.value = (structure?.legalEntities ?? []).map(entity => ({ id: entity.id, name: entity.name, format: stored.value[entity.id] ?? DEFAULT_FORMAT }));
  const lead = settingOf(TERM_ENDING_LEAD_DAYS)?.value;
  leadDays.value = typeof lead === 'number' ? String(lead) : '';
});

/** Whether a format has exactly one sequence placeholder and nothing else in braces. */
const valid = (format: string) => format.length > 0 && format.length <= 40 && [...format.matchAll(SEQ)].length === 1 && !/[{}]/.test(format.replace(SEQ, ''));
const preview = (format: string) => (valid(format) ? format.replace(SEQ, (_match, width?: string) => '42'.padStart(Number(width ?? 0), '0')) : null);

async function saveFormats() {
  const setting = settingOf(REGISTRATION_FORMATS);
  if (!setting) return;
  const value = Object.fromEntries(rows.value.filter(row => row.format.trim() !== DEFAULT_FORMAT).map(row => [row.id, row.format.trim()]));
  if (await change.run({ key: REGISTRATION_FORMATS, value }, { expectedVersion: setting.version })) await settings.refresh();
}

async function saveLeadDays() {
  const setting = settingOf(TERM_ENDING_LEAD_DAYS);
  if (!setting) return;
  const days = leadDays.value.trim() ? Number(leadDays.value) : null;
  if (await change.run({ key: TERM_ENDING_LEAD_DAYS, value: days }, { expectedVersion: setting.version })) await settings.refresh();
}

const allValid = computed(() => rows.value.every(row => valid(row.format.trim())));
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.people.relationships_core.settings.title')"
      :description="t('huvela.people.relationships_core.settings.description')"
    />
    <HuvelaRegion :query="settings">
      <template #default>
        <div class="flex flex-col gap-6">
          <div class="flex flex-col gap-3">
            <h3 class="text-sm font-medium text-highlighted">
              {{ t('huvela.people.relationships_core.settings.registration_formats') }}
            </h3>
            <p class="text-sm text-muted">
              {{ t('huvela.people.relationships_core.settings.registration_formats_help', TOKENS) }}
            </p>
            <UFormField
              v-for="row in rows"
              :key="row.id"
              :label="row.name"
              :error="valid(row.format.trim()) ? undefined : t('huvela.people.relationships_core.settings.format_invalid', TOKENS)"
              :help="preview(row.format.trim()) ? t('huvela.people.relationships_core.settings.format_preview', { number: preview(row.format.trim()) }) : undefined"
            >
              <UInput
                v-model="row.format"
                class="w-full @3xl:w-80"
                spellcheck="false"
                autocomplete="off"
              />
            </UFormField>
            <div>
              <UButton
                :label="t('huvela.people.relationships_core.settings.save_formats')"
                color="neutral"
                variant="outline"
                :disabled="!allValid"
                :loading="change.pending"
                @click="saveFormats"
              />
            </div>
          </div>
          <div class="flex flex-wrap items-end gap-3">
            <UFormField
              :label="t('huvela.people.relationships_core.settings.term_ending_lead_days')"
              :description="t('huvela.people.relationships_core.settings.term_ending_lead_days_help')"
            >
              <UInput
                v-model="leadDays"
                type="number"
                min="1"
                max="365"
                class="w-full @3xl:w-40"
              />
            </UFormField>
            <UButton
              :label="t('huvela.people.relationships_core.settings.save_lead_days')"
              color="neutral"
              variant="outline"
              :loading="change.pending"
              @click="saveLeadDays"
            />
          </div>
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
