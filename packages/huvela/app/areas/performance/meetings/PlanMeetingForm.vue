<script setup lang="ts">
/**
 * Plans a Meeting of a 1:1 Series: a date and, optionally, a time, read in the viewer's own time
 * zone. Marking a Meeting held plans the next one by the cadence, so this form is for the first
 * Meeting and for an extra one.
 *
 * @example
 * <PlanMeetingForm v-model:open="open" :series-id="id" @planned="refresh" />
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useHuvelaQuery } from '../../../kernel/screens';
import { useSeriesCommands } from './queries';

const props = defineProps<{ seriesId: string }>();
const emit = defineEmits<{ planned: [meetingId: string] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useSeriesCommands(() => props.seriesId);
const defaults = useHuvelaQuery<{ agendaTemplates: { title: string; topics: string[] }[] }>('/api/huvela/ui/performance/meeting-defaults');
const agendaItems = computed(() => [{ value: -1, label: t('huvela.performance.settings.noTemplate') },
  ...(defaults.data?.agendaTemplates ?? []).map((item, value) => ({ value, label: item.title }))]);

interface PlanState {
  on: string;
  time: string;
  agenda: number;
}

const schema = z.object({
  on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'required'),
  time: z.string().regex(/^(\d{2}:\d{2})?$/, 'time'),
  agenda: z.number().int(),
});

const initial = (): PlanState => ({ on: '', time: '', agenda: -1 });
const form = useImansForm(schema, initial());
const idempotencyKey = computed(() => `performance-meeting-${form.id}`);
const zone = computed(() => Intl.DateTimeFormat().resolvedOptions().timeZone);

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

async function onSubmit(): Promise<void> {
  const time = form.state.time === '' ? null : `${form.state.time}:00`;
  const agendaTopics = defaults.data?.agendaTemplates[form.state.agenda]?.topics;
  const planned = await commands.plan.run({ on: form.state.on, time, timeZone: time ? zone.value : null, agendaTopics }, { idempotencyKey: idempotencyKey.value });
  if (!planned) {
    form.formError.value = commands.plan.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('planned', planned.id);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.performance.meetings.plan.title')"
    :form-id="form.id"
    :submit-label="t('huvela.performance.meetings.plan.submit')"
    :loading="commands.plan.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.performance.meetings.plan.intro') }}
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
        name="on"
        :label="t('huvela.performance.meetings.plan.date')"
        required
      >
        <UInput
          v-model="form.state.on"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="time"
        :label="t('huvela.performance.meetings.plan.time')"
        :description="t('huvela.performance.meetings.plan.time_help', { zone })"
      >
        <UInput
          v-model="form.state.time"
          type="time"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="agendaItems.length > 1"
        name="agenda"
        :label="t('huvela.performance.settings.agenda')"
      >
        <USelect
          v-model="form.state.agenda"
          :items="agendaItems"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
