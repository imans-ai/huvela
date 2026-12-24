<script setup lang="ts">
/**
 * Starts a 1:1 Series. From My team › Growth a manager starts a series with one of their reports,
 * active at once (`reportRelationshipId` given). From For me › Growth a person proposes a peer,
 * mentor or skip-level series to a colleague, who accepts or declines it. The cadence plans the
 * next Meeting each time one is held.
 *
 * @example
 * <StartSeriesForm v-model:open="open" :report="{ relationshipId, name }" @started="(id) => navigateTo(`/huvela/me/growth/one-on-ones/${id}`)" />
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { PersonPicker } from '../../people';
import { useHuvelaQuery } from '../../../kernel/screens';
import { useStartSeries } from './queries';
import { CADENCES, type Cadence, SERIES_KINDS, type SeriesKind } from './types';

const props = withDefaults(defineProps<{
  /** The report a manager starts a series with; `null`: the viewer picks a colleague. */
  report?: { relationshipId: string; name: string } | null;
}>(), { report: null });
const emit = defineEmits<{ started: [seriesId: string] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const start = useStartSeries();
const defaults = useHuvelaQuery<{ cadence: Cadence }>('/api/huvela/ui/performance/meeting-defaults');

const PROPOSED_KINDS = ['peer', 'mentor', 'skip_level'] as const satisfies readonly SeriesKind[];

interface StartState {
  kind: SeriesKind;
  personId: string | null;
  relationshipId: string;
  cadence: Cadence;
}

const schema = z.object({
  kind: z.enum(SERIES_KINDS),
  personId: z.string().nullable(),
  relationshipId: z.string().min(1, 'required'),
  cadence: z.enum(CADENCES),
});

const initial = (): StartState => ({
  kind: props.report ? 'manager_report' : 'peer',
  personId: null,
  relationshipId: props.report?.relationshipId ?? '',
  cadence: defaults.data?.cadence ?? 'biweekly',
});
const form = useImansForm(schema, initial());
const idempotencyKey = computed(() => `performance-series-${form.id}`);

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const kindItems = computed(() => PROPOSED_KINDS.map(value => ({ value, label: t(`huvela.performance.meetings.kinds.${value}`) })));
const cadenceItems = computed(() => CADENCES.map(value => ({ value, label: t(`huvela.performance.meetings.cadences.${value}`) })));

function onPick(item: { relationshipId: string } | null): void {
  form.state.relationshipId = item?.relationshipId ?? '';
}

async function onSubmit(): Promise<void> {
  const started = await start.run({ kind: form.state.kind, relationshipId: form.state.relationshipId, cadence: form.state.cadence }, { idempotencyKey: idempotencyKey.value });
  if (!started) {
    form.formError.value = start.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('started', started.id);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="props.report ? t('huvela.performance.meetings.start.title_with', { name: props.report.name }) : t('huvela.performance.meetings.start.title')"
    :form-id="form.id"
    :submit-label="props.report ? t('huvela.performance.meetings.start.submit') : t('huvela.performance.meetings.start.propose')"
    :loading="start.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ props.report ? t('huvela.performance.meetings.start.intro_manager') : t('huvela.performance.meetings.start.intro_proposed') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <template v-if="!props.report">
        <UFormField
          name="kind"
          :label="t('huvela.performance.meetings.start.kind')"
          :description="t(`huvela.performance.meetings.start.kind_help.${form.state.kind}`)"
          required
        >
          <USelect
            :model-value="PROPOSED_KINDS.find(kind => kind === form.state.kind)"
            class="w-full"
            :items="kindItems"
            @update:model-value="form.state.kind = $event ?? 'peer'"
          />
        </UFormField>
        <UFormField
          name="relationshipId"
          :label="t('huvela.performance.meetings.start.person')"
          required
        >
          <PersonPicker
            v-model="form.state.personId"
            :label="t('huvela.performance.meetings.start.person')"
            @select="onPick"
          />
        </UFormField>
      </template>
      <UFormField
        name="cadence"
        :label="t('huvela.performance.meetings.start.cadence')"
        :description="t('huvela.performance.meetings.start.cadence_help')"
        required
      >
        <USelect
          v-model="form.state.cadence"
          class="w-full"
          :items="cadenceItems"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
