<script setup lang="ts">
/**
 * Moves a Journey's Reference Dates: HR changes a date, sees what moves first (the dry run: open
 * Tasks with their before and after due days, Statutory ones first, and deadlines already missed or
 * missed by the move), and only then applies it with a reason. The dates the Journey opened with
 * stay on record.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { useTimeFormat } from '../../../kernel/time';
import { useJourneyCommands } from './queries';
import type { DateChangePreview, JourneyView } from './types';

const props = defineProps<{ journey: JourneyView }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();
const commands = useJourneyCommands();

interface DatesState {
  dates: { name: string; value: string }[];
  reason: string;
}

const schema = z.object({ dates: z.array(z.object({ name: z.string(), value: z.string().min(1) })), reason: z.string().trim().min(1).max(500) });
const initial = (): DatesState => ({ dates: Object.entries(props.journey.referenceDates).map(([name, value]) => ({ name, value })), reason: '' });
const form = useImansForm(schema, initial());
const preview = ref<DateChangePreview | null>(null);

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  preview.value = null;
});
watch(() => form.state.dates.map(entry => entry.value).join(','), () => {
  preview.value = null;
});

const changes = computed(() => Object.fromEntries(form.state.dates.filter(entry => entry.value !== props.journey.referenceDates[entry.name]).map(entry => [entry.name, entry.value])));
const originalOf = (name: string) => {
  const original = props.journey.originalReferenceDates[name];
  return original && original !== props.journey.referenceDates[name] ? t('huvela.journeys.engine.dates.original', { date: format.date(original) }) : undefined;
};

async function runPreview(): Promise<void> {
  form.formError.value = null;
  const answer = await commands.previewDates.run({ journeyId: props.journey.id, referenceDates: changes.value });
  if (!answer) {
    form.formError.value = commands.previewDates.message ?? null;
    return;
  }
  preview.value = answer;
}

async function onSubmit(): Promise<void> {
  if (!preview.value) return;
  const saved = await commands.applyDates.run({ journeyId: props.journey.id, referenceDates: changes.value, reason: form.state.reason }, { expectedVersion: props.journey.version });
  if (!saved) {
    form.formError.value = commands.applyDates.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}

const titleOf = (move: DateChangePreview['moves'][number]) => (move.titleKey ? t(move.titleKey) : move.title);
const dayOf = (day: string | null) => (day ? format.date(day) : t('huvela.journeys.engine.no_due'));
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.journeys.engine.dates.title')"
    :form-id="form.id"
    :submit-label="t('huvela.journeys.engine.dates.apply')"
    :loading="commands.applyDates.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.journeys.engine.dates.intro') }}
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
        v-for="(entry, index) in form.state.dates"
        :key="entry.name"
        :name="`dates.${index}.value`"
        :label="t(`huvela.journeys.engine.reference_dates.${entry.name}`)"
        :description="originalOf(entry.name)"
      >
        <UInput
          v-model="entry.value"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UButton
        :label="t('huvela.journeys.engine.dates.preview')"
        icon="i-lucide-scan-eye"
        color="neutral"
        variant="outline"
        :loading="commands.previewDates.pending"
        :disabled="Object.keys(changes).length === 0"
        @click="runPreview"
      />
      <section
        v-if="preview"
        class="flex flex-col gap-2"
        :aria-label="t('huvela.journeys.engine.dates.what_moves')"
      >
        <ImansSectionHeader
          :title="t('huvela.journeys.engine.dates.what_moves')"
          :level="3"
        />
        <p
          v-if="preview.moves.length === 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.journeys.engine.dates.nothing_moves') }}
        </p>
        <ul
          v-else
          role="list"
          class="flex flex-col divide-y divide-default"
        >
          <li
            v-for="move in preview.moves"
            :key="move.key"
            class="flex flex-col gap-1 py-2"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-medium text-highlighted">{{ titleOf(move) }}</span>
              <UBadge
                v-if="move.class === 'statutory'"
                :label="t('huvela.journeys.engine.classes.statutory')"
                icon="i-lucide-scale"
                color="info"
                variant="subtle"
              />
            </div>
            <span class="text-sm text-muted">
              <s>{{ dayOf(move.from) }}</s>
              <span aria-hidden="true"> → </span>
              <span class="sr-only">{{ t('huvela.journeys.engine.dates.becomes') }}</span>
              {{ dayOf(move.to) }}
            </span>
            <span
              v-if="move.alreadyMissed"
              class="text-sm text-warning"
            >{{ t('huvela.journeys.engine.dates.already_missed') }}</span>
            <span
              v-else-if="move.missedAfter"
              class="text-sm text-warning"
            >{{ t('huvela.journeys.engine.dates.missed_after') }}</span>
          </li>
        </ul>
      </section>
      <UFormField
        name="reason"
        :label="t('huvela.journeys.engine.fields.reason')"
        required
      >
        <UTextarea
          v-model="form.state.reason"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <p
        v-if="!preview"
        class="text-sm text-muted"
      >
        {{ t('huvela.journeys.engine.dates.preview_first') }}
      </p>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
