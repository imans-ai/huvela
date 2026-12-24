<script setup lang="ts">
/**
 * Waives one item of a Journey: a reason class and a note; an exception names the day its follow-up
 * Task is due. The server refuses what may not be waived (a Pack Block item marked never, the
 * subject's own Acceptance, a Journey where the viewer is the subject or the line manager); being
 * overdue is never a reason.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useJourneyCommands } from './queries';
import { type JourneyItem, type JourneyView, WAIVER_CLASSES, type WaiverClass } from './types';

const props = defineProps<{ journey: JourneyView; item: JourneyItem | null }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useJourneyCommands();

interface WaiveState {
  reasonClass: WaiverClass;
  note: string;
  followUpOn: string;
}

const schema = z.object({
  reasonClass: z.enum(WAIVER_CLASSES),
  note: z.string().trim().min(1).max(1000),
  followUpOn: z.string(),
}).refine(value => value.reasonClass !== 'exception' || value.followUpOn !== '', { path: ['followUpOn'], message: 'required' });

const initial = (): WaiveState => ({ reasonClass: props.item?.waiver === 'held_outside' ? 'held_outside' : 'not_applicable', note: '', followUpOn: '' });
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const classItems = computed(() => WAIVER_CLASSES
  .filter(value => props.item?.waiver !== 'held_outside' || value === 'held_outside')
  .map(value => ({ value, label: t(`huvela.journeys.engine.waiver_classes.${value}`) })));

async function onSubmit(): Promise<void> {
  if (!props.item) return;
  const saved = await commands.waive.run({
    journeyId: props.journey.id,
    itemKey: props.item.key,
    reasonClass: form.state.reasonClass,
    note: form.state.note,
    followUpOn: form.state.reasonClass === 'exception' ? form.state.followUpOn : null,
  }, { expectedVersion: props.journey.version });
  if (!saved) {
    form.formError.value = commands.waive.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.journeys.engine.waive.title')"
    :form-id="form.id"
    :submit-label="t('huvela.journeys.engine.waive.submit')"
    :loading="commands.waive.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ item ? (item.titleKey ? t(item.titleKey) : item.title) : '' }}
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
        name="reasonClass"
        :label="t('huvela.journeys.engine.waive.reason_class')"
        required
      >
        <USelect
          v-model="form.state.reasonClass"
          class="w-full"
          :items="classItems"
        />
      </UFormField>
      <UFormField
        name="note"
        :label="t('huvela.journeys.engine.waive.note')"
        required
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <UFormField
        v-if="form.state.reasonClass === 'exception'"
        name="followUpOn"
        :label="t('huvela.journeys.engine.waive.follow_up')"
        :description="t('huvela.journeys.engine.waive.follow_up_help')"
        required
      >
        <UInput
          v-model="form.state.followUpOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
