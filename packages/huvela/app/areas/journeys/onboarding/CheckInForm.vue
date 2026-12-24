<script setup lang="ts">
/**
 * Holds a Check-in, or writes the newcomer's own notes on it. The manager (or HR) records the day
 * it was held, their notes and the attention points raised (a topic, a note, a follow-up day); the
 * newcomer writes their notes only. There is no score. The form says not to record health
 * information.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useCatalogOptions } from '../../../kernel/catalog';
import { type AttentionPointBody, useOnboardingCommands } from './queries';
import { ATTENTION_TOPIC_KIND, type CheckInView } from './types';

const props = defineProps<{ checkIn: CheckInView | null; writer: 'subject' | 'manager' }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useOnboardingCommands();
const topics = useCatalogOptions(ATTENTION_TOPIC_KIND);

interface PointState {
  topic: string;
  note: string;
  followUpOn: string;
}

interface CheckInState {
  heldOn: string;
  notes: string;
  points: PointState[];
}

const schema = z.object({
  heldOn: z.string(),
  notes: z.string().max(4000),
  points: z.array(z.object({ topic: z.string().min(1), note: z.string().trim().min(1).max(1000), followUpOn: z.string() })).max(20),
});

const holding = computed(() => props.writer === 'manager');

const initial = (): CheckInState => ({
  heldOn: '',
  notes: (holding.value ? props.checkIn?.managerNotes : props.checkIn?.newcomerNotes) ?? '',
  points: [],
});
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

function addPoint(): void {
  form.state.points.push({ topic: topics.options.value[0]?.value ?? '', note: '', followUpOn: '' });
}

function removePoint(index: number): void {
  form.state.points.splice(index, 1);
}

async function onSubmit(): Promise<void> {
  if (!props.checkIn) return;
  const notes = form.state.notes.trim() === '' ? null : form.state.notes.trim();
  const attentionPoints: AttentionPointBody[] = form.state.points.map(point => ({
    topic: point.topic, note: point.note.trim(), followUpOn: point.followUpOn === '' ? null : point.followUpOn,
  }));
  const body = holding.value
    ? { checkInId: props.checkIn.id, notes, heldOn: form.state.heldOn === '' ? null : form.state.heldOn, attentionPoints }
    : { checkInId: props.checkIn.id, notes };
  const saved = await commands.holdCheckIn.run(body, { expectedVersion: props.checkIn.version });
  if (!saved) {
    form.formError.value = commands.holdCheckIn.message ?? null;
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
    :title="holding ? t('huvela.journeys.onboarding.check_ins.hold_title', { days: checkIn?.milestone ?? 0 }) : t('huvela.journeys.onboarding.check_ins.own_title', { days: checkIn?.milestone ?? 0 })"
    :form-id="form.id"
    :submit-label="holding ? t('huvela.journeys.onboarding.check_ins.hold') : t('huvela.journeys.onboarding.check_ins.save_own')"
    :loading="commands.holdCheckIn.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ holding ? t('huvela.journeys.onboarding.check_ins.hold_intro') : t('huvela.journeys.onboarding.check_ins.own_intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UAlert
        icon="i-lucide-shield-alert"
        color="warning"
        variant="subtle"
        :title="t('huvela.journeys.onboarding.check_ins.no_health')"
      />
      <UFormField
        v-if="holding"
        name="heldOn"
        :label="t('huvela.journeys.onboarding.check_ins.held_on')"
        :description="t('huvela.journeys.onboarding.check_ins.held_on_help')"
      >
        <UInput
          v-model="form.state.heldOn"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="notes"
        :label="holding ? t('huvela.journeys.onboarding.check_ins.manager_notes') : t('huvela.journeys.onboarding.check_ins.newcomer_notes')"
      >
        <UTextarea
          v-model="form.state.notes"
          class="w-full"
          :rows="5"
        />
      </UFormField>
      <fieldset
        v-if="holding"
        class="flex flex-col gap-3"
      >
        <legend class="text-sm font-medium text-highlighted">
          {{ t('huvela.journeys.onboarding.check_ins.points') }}
        </legend>
        <p class="text-sm text-muted">
          {{ t('huvela.journeys.onboarding.check_ins.points_help') }}
        </p>
        <div
          v-for="(point, index) in form.state.points"
          :key="index"
          class="flex flex-col gap-3 rounded-md border border-default p-3"
        >
          <UFormField
            :name="`points.${index}.topic`"
            :label="t('huvela.journeys.onboarding.check_ins.topic')"
            required
          >
            <USelect
              v-model="point.topic"
              class="w-full"
              :items="topics.options.value"
            />
          </UFormField>
          <UFormField
            :name="`points.${index}.note`"
            :label="t('huvela.journeys.onboarding.check_ins.point_note')"
            required
          >
            <UTextarea
              v-model="point.note"
              class="w-full"
              :rows="2"
            />
          </UFormField>
          <UFormField
            :name="`points.${index}.followUpOn`"
            :label="t('huvela.journeys.onboarding.check_ins.follow_up')"
          >
            <UInput
              v-model="point.followUpOn"
              type="date"
              class="w-full"
            />
          </UFormField>
          <div>
            <UButton
              :label="t('huvela.journeys.onboarding.check_ins.remove_point')"
              icon="i-lucide-trash-2"
              color="neutral"
              variant="outline"
              @click="removePoint(index)"
            />
          </div>
        </div>
        <div>
          <UButton
            :label="t('huvela.journeys.onboarding.check_ins.add_point')"
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            :disabled="form.state.points.length >= 20"
            @click="addPoint"
          />
        </div>
      </fieldset>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
