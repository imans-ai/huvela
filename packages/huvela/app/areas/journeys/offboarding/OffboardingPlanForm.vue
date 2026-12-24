<script setup lang="ts">
/**
 * Plans an Offboarding Case, or revises its plan: how notice is served, the last day HR asks for,
 * the worker's reduced-hours choice and, for a resignation, the day the team may be told. The
 * pack's plan turns it into a Notice Record revision and the termination draft in one command. Once
 * the ending is submitted, a new Modality or regime restarts the decision; new dates under an
 * authority only move the plan.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useOffboardingCommands } from './queries';
import { MODALITIES, type Modality, type OffboardingCaseView, REDUCED_HOURS_OPTIONS, REGIMES, type ReducedHoursOption, type Regime } from './types';

const props = defineProps<{ view: OffboardingCaseView }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const commands = useOffboardingCommands();
const KEY = 'huvela.journeys.offboarding';

const NO_OPTION = 'none';

interface PlanState {
  modality: Modality;
  regime: Regime;
  requestedLastDay: string;
  reducedHoursOption: ReducedHoursOption | typeof NO_OPTION;
  announceFrom: string;
}

const schema = z.object({
  modality: z.enum(MODALITIES),
  regime: z.enum(REGIMES),
  requestedLastDay: z.string(),
  reducedHoursOption: z.enum(['two_hours_daily', 'seven_days', 'none']),
  announceFrom: z.string(),
});

const latest = computed(() => props.view.notices.at(-1) ?? null);
const revising = computed(() => props.view.state !== 'planning' || latest.value !== null);
const initial = (): PlanState => ({
  modality: props.view.modality ?? 'dismissal',
  regime: props.view.regime,
  requestedLastDay: props.view.proposedLastDay ?? '',
  reducedHoursOption: latest.value?.reducedHoursOption ?? NO_OPTION,
  announceFrom: props.view.announceFrom ?? '',
});
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const modalityItems = computed(() => MODALITIES.map(value => ({ value, label: t(`${KEY}.modalities.${value}`) })));
const regimeItems = computed(() => REGIMES.map(value => ({ value, label: t(`${KEY}.regimes.${value}`) })));
const optionItems = computed(() => [NO_OPTION, ...REDUCED_HOURS_OPTIONS].map(value => ({ value, label: t(`${KEY}.reduced_hours.${value}`) })));
const command = computed(() => (revising.value ? commands.revise : commands.plan));
const restarts = computed(() => props.view.state !== 'planning' && (form.state.modality !== props.view.modality || form.state.regime !== props.view.regime));

async function onSubmit(): Promise<void> {
  const body = {
    caseId: props.view.id,
    regime: form.state.regime,
    requestedLastDay: form.state.requestedLastDay === '' ? null : form.state.requestedLastDay,
    reducedHoursOption: form.state.reducedHoursOption === NO_OPTION ? null : form.state.reducedHoursOption,
    announceFrom: form.state.announceFrom === '' ? null : form.state.announceFrom,
    ...(revising.value ? { modality: form.state.modality } : {}),
  };
  const saved = await command.value.run(body, { expectedVersion: props.view.version });
  if (!saved) {
    form.formError.value = command.value.message ?? null;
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
    :title="t(revising ? `${KEY}.plan.revise_title` : `${KEY}.plan.title`)"
    :form-id="form.id"
    :submit-label="t(revising ? `${KEY}.plan.revise_submit` : `${KEY}.plan.submit`)"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`${KEY}.plan.intro`) }}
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
        v-if="revising"
        name="modality"
        :label="t(`${KEY}.plan.modality`)"
        required
      >
        <USelect
          v-model="form.state.modality"
          class="w-full"
          :items="modalityItems"
        />
      </UFormField>
      <UFormField
        name="regime"
        :label="t(`${KEY}.plan.regime`)"
        :description="t(`${KEY}.regime_help.${form.state.regime}`)"
        required
      >
        <USelect
          v-model="form.state.regime"
          class="w-full"
          :items="regimeItems"
        />
      </UFormField>
      <UFormField
        name="requestedLastDay"
        :label="t(`${KEY}.plan.last_day`)"
        :description="t(`${KEY}.plan.last_day_help`)"
      >
        <UInput
          v-model="form.state.requestedLastDay"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="form.state.regime === 'worked'"
        name="reducedHoursOption"
        :label="t(`${KEY}.plan.reduced_hours`)"
      >
        <USelect
          v-model="form.state.reducedHoursOption"
          class="w-full"
          :items="optionItems"
        />
      </UFormField>
      <UFormField
        v-if="view.disclosed"
        name="announceFrom"
        :label="t(`${KEY}.plan.announce_from`)"
        :description="t(`${KEY}.plan.announce_from_help`)"
      >
        <UInput
          v-model="form.state.announceFrom"
          type="date"
          class="w-full"
        />
      </UFormField>
      <UAlert
        v-if="restarts"
        icon="i-lucide-rotate-ccw"
        color="warning"
        variant="subtle"
        :title="t(`${KEY}.plan.restarts`)"
      />
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
