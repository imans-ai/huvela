<script setup lang="ts">
/**
 * Records the identified Exit Conversation: held, with the interviewer's notes and the Departure
 * Factors the person named, or declined. It is voluntary, nothing depends on it, and only readers
 * of exit material see what is written here; the line manager never does.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useOffboardingCommands } from './queries';
import { DEPARTURE_FACTORS, type ExitView } from './types';

const props = defineProps<{ caseId: string; exit: ExitView | null }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useOffboardingCommands();
const KEY = 'huvela.journeys.offboarding.exit';
const OUTCOMES = ['held', 'declined'] as const;

interface ExitState {
  outcome: (typeof OUTCOMES)[number];
  heldOn: string;
  notes: string;
  departureFactors: (typeof DEPARTURE_FACTORS)[number][];
}

const schema = z.object({
  outcome: z.enum(OUTCOMES),
  heldOn: z.string(),
  notes: z.string().max(4000),
  departureFactors: z.array(z.enum(DEPARTURE_FACTORS)),
});
const initial = (): ExitState => ({ outcome: 'held', heldOn: '', notes: '', departureFactors: [] });
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const outcomeItems = computed(() => OUTCOMES.map(value => ({ value, label: t(`${KEY}.outcomes.${value}`) })));
const factorItems = computed(() => DEPARTURE_FACTORS.map(value => ({ value, label: t(`${KEY}.factors.${value}`) })));

async function onSubmit(): Promise<void> {
  if (!props.exit) return;
  const held = form.state.outcome === 'held';
  const notes = form.state.notes.trim();
  const saved = await commands.recordExit.run({
    caseId: props.caseId,
    outcome: form.state.outcome,
    heldOn: held && form.state.heldOn !== '' ? form.state.heldOn : null,
    notes: held && notes !== '' ? notes : null,
    departureFactors: held ? form.state.departureFactors : [],
  }, { expectedVersion: props.exit.version });
  if (!saved) {
    form.formError.value = commands.recordExit.message ?? null;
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
    :title="t(`${KEY}.record_title`)"
    :form-id="form.id"
    :submit-label="t(`${KEY}.record_submit`)"
    :loading="commands.recordExit.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`${KEY}.record_intro`) }}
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
        name="outcome"
        :label="t(`${KEY}.outcome`)"
        required
      >
        <USelect
          v-model="form.state.outcome"
          class="w-full"
          :items="outcomeItems"
        />
      </UFormField>
      <template v-if="form.state.outcome === 'held'">
        <UFormField
          name="heldOn"
          :label="t(`${KEY}.held_on`)"
        >
          <UInput
            v-model="form.state.heldOn"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="departureFactors"
          :label="t(`${KEY}.departure_factors`)"
        >
          <USelect
            v-model="form.state.departureFactors"
            class="w-full"
            multiple
            :items="factorItems"
          />
        </UFormField>
        <UFormField
          name="notes"
          :label="t(`${KEY}.notes`)"
        >
          <UTextarea
            v-model="form.state.notes"
            class="w-full"
            :rows="5"
          />
        </UFormField>
      </template>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
