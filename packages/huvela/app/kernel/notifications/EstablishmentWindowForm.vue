<script setup lang="ts">
/**
 * Sets one Establishment's Contact Window in a slideover: the Country Pack's default, its own
 * working hours per day of the week (in the Establishment's zone), or "no single window" for an
 * Establishment that works in shifts. Saved against the version it was opened on.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useHuvelaCommand } from '../screens';
import {
  type DayHours, type EstablishmentWindowSetting, type EstablishmentWindowView, type WindowSpan, dayHoursOf, isWindowSetting, validDayHours, windowOf,
} from './wire';

const props = defineProps<{ establishment: EstablishmentWindowView | null }>();
const emit = defineEmits<{ saved: [establishment: EstablishmentWindowView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();

interface WindowFormState {
  setting: EstablishmentWindowSetting;
  days: DayHours[];
}

function stateOf(establishment: EstablishmentWindowView | null): WindowFormState {
  return {
    setting: establishment?.setting ?? 'default',
    days: dayHoursOf(establishment?.window ?? establishment?.defaultWindow ?? []),
  };
}

const schema = z.object({
  setting: z.enum(['default', 'window', 'no_single_window']),
  days: z.array(z.object({ day: z.number(), worked: z.boolean(), from: z.string(), to: z.string() })),
}).refine(state => state.setting !== 'window' || validDayHours(state.days), { path: ['days'], message: t('huvela.notifications.contact_window.form.invalid_days') });

const form = useImansForm(schema, stateOf(props.establishment));

watch(open, (opened) => {
  if (opened) form.reset(stateOf(props.establishment));
});

function setSetting(value: unknown) {
  if (isWindowSetting(value)) form.state.setting = value;
}

function setWorked(row: DayHours, on: unknown) {
  row.worked = on === true;
}

const settingItems = computed(() => (['default', 'window', 'no_single_window'] as const).map(value => ({
  value,
  label: t(`huvela.notifications.contact_window.settings.${value}`),
  description: t(`huvela.notifications.contact_window.settings.${value}_help`),
})));

const save = useHuvelaCommand<{ establishmentId: string; setting: EstablishmentWindowSetting; window: WindowSpan[] | null }, EstablishmentWindowView>(
  'POST',
  '/api/huvela/ui/notifications/contact-window/establishment',
);

async function onSubmit() {
  if (!props.establishment) return;
  form.clearErrors();
  const saved = await save.run({
    establishmentId: props.establishment.establishmentId,
    setting: form.state.setting,
    window: form.state.setting === 'window' ? windowOf(form.state.days) : null,
  }, { expectedVersion: props.establishment.version });
  if (!saved) {
    form.formError.value = save.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.notifications.contact_window.form.title', { name: establishment?.name ?? '' })"
    :form-id="form.id"
    :submit-label="t('huvela.notifications.contact_window.form.save')"
    :loading="save.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.notifications.contact_window.form.intro', { zone: establishment?.timeZone ?? '' }) }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="setting"
        :label="t('huvela.notifications.contact_window.form.setting')"
        required
      >
        <URadioGroup
          :model-value="form.state.setting"
          :items="settingItems"
          :ui="{ item: 'min-h-11' }"
          @update:model-value="setSetting"
        />
      </UFormField>
      <UFormField
        v-if="form.state.setting === 'window'"
        name="days"
        :label="t('huvela.notifications.contact_window.form.days')"
        :description="t('huvela.notifications.contact_window.form.days_help')"
      >
        <ul
          role="list"
          class="flex flex-col gap-3"
        >
          <li
            v-for="row in form.state.days"
            :key="row.day"
            class="grid grid-cols-1 items-center gap-2 @md:grid-cols-3"
          >
            <UCheckbox
              :model-value="row.worked"
              :label="t(`huvela.notifications.contact_window.days.${row.day}`)"
              class="min-h-11"
              @update:model-value="(on) => setWorked(row, on)"
            />
            <UInput
              v-model="row.from"
              type="time"
              :disabled="!row.worked"
              :aria-label="t('huvela.notifications.contact_window.form.from', { day: t(`huvela.notifications.contact_window.days.${row.day}`) })"
            />
            <UInput
              v-model="row.to"
              type="time"
              :disabled="!row.worked"
              :aria-label="t('huvela.notifications.contact_window.form.to', { day: t(`huvela.notifications.contact_window.days.${row.day}`) })"
            />
          </li>
        </ul>
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
