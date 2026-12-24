<script setup lang="ts">
/**
 * The Round wizard: who is asked (every employee, or an Audience by criteria),
 * the identity mode (anonymous; identified only for a custom form, locked once scheduled), the
 * breakdowns (at most four Group Dimensions and the unit level), with the preview beside them; then
 * the dates, the share date promised in the invitation and, for a pulse, its Series. Scheduling
 * stores the Audience version; the Round opens at its opening time.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { type AudienceDraft, AudiencePicker, definitionOf, draftAddressesAnyone, draftOf, emptyDraft, useAudienceDescription } from '../../../kernel/audience';
import { useTimeFormat } from '../../../kernel/time';
import { type SurveyView, localized } from '../surveys/model';
import { useClimateCommand } from '../surveys/queries';
import ForecastPanel from './ForecastPanel.vue';
import {
  type AudiencePreviewView, GROUP_DIMENSIONS, type GroupDimension, type RoundIdentityMode, type RoundView, dimensionsProblem, instantFromLocal, localFromInstant,
} from './model';
import { useComparisonRounds, useSurveySeries } from './queries';

const props = withDefaults(defineProps<{
  survey: SurveyView;
  /** The scheduled Round being changed; none to schedule a new one. */
  round?: RoundView | null;
}>(), { round: null });
const emit = defineEmits<{ saved: [id: string] }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const EMPLOYEES = { groups: [[{ kind: 'relationship_kind', values: ['employee'] }]], persons: [], exclusions: { groups: [], persons: [] } };

type AudienceMode = 'employees' | 'keep' | 'custom';
const audienceMode = ref<AudienceMode>(props.round ? 'keep' : 'employees');
const audience = ref<AudienceDraft>(emptyDraft());
const identityMode = ref<RoundIdentityMode>(props.round?.identityMode ?? 'anonymous');
const dimensions = ref<GroupDimension[]>(props.round ? [...props.round.dimensions] : ['unit_top', 'reporting_group']);
const unitLevel = ref(props.round?.unitLevel ?? 1);
const seriesId = ref<string>(props.round?.seriesId ?? '');
const NO_SERIES = 'none';
const NO_COMPARISON = 'none';
const comparisonRoundId = ref(props.round?.comparisonRoundId ?? NO_COMPARISON);
const shareReportingGroup = ref(props.round?.shareReportingGroup ?? false);
const canShareGroup = computed(() => identityMode.value === 'anonymous' && dimensions.value.includes('reporting_group'));
const standaloneAnonymous = computed(() => identityMode.value === 'anonymous' && !seriesId.value);
const comparisons = useComparisonRounds();
const comparisonItems = computed(() => [
  { value: NO_COMPARISON, label: t('huvela.climate.rounds.wizard.no_comparison') },
  ...(comparisons.data ?? []).map(round => ({ value: round.roundId, label: t('huvela.climate.rounds.wizard.comparison_option', {
    survey: localized(round.title, locale.value), date: format.instant(round.closedAt),
  }) })),
]);

function plusDays(days: number, hour: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return localFromInstant(date.toISOString());
}
const opensAt = ref(props.round ? localFromInstant(props.round.opensAt) : plusDays(1, 9));
const closesAt = ref(props.round ? localFromInstant(props.round.closesAt) : plusDays(15, 18));
const shareOn = ref(props.round?.shareOn ?? plusDays(22, 9).slice(0, 10));
const formError = ref<string | null>(null);
let idempotencyKey = crypto.randomUUID();

const kept = useAudienceDescription(() => (props.round ? props.round.audienceVersionId : null));
function audienceDefinition(): unknown | null {
  if (audienceMode.value === 'employees') return EMPLOYEES;
  if (audienceMode.value === 'keep') return kept.value ? definitionOf(draftOf(kept.value)) : null;
  return draftAddressesAnyone(audience.value) ? definitionOf(audience.value) : null;
}
function changeAudience(): void {
  if (kept.value) audience.value = draftOf(kept.value);
  audienceMode.value = 'custom';
}

const series = useSurveySeries(() => props.survey.id);
const seriesItems = computed(() => [
  { value: NO_SERIES, label: t('huvela.climate.rounds.wizard.no_series') },
  ...(series.data ?? []).filter(item => item.state === 'active').map(item => ({ value: item.id, label: t('huvela.climate.rounds.series.every', { count: item.cadenceDays }, item.cadenceDays) })),
]);
const seriesValue = computed({
  get: () => seriesId.value || NO_SERIES,
  set: (value: string) => {
    seriesId.value = value === NO_SERIES ? '' : value;
  },
});

const modeItems = computed(() => [
  { value: 'anonymous' as const, label: t('huvela.climate.rounds.modes.anonymous'), description: t('huvela.climate.rounds.modes.anonymous_help') },
  ...(props.survey.kind === 'custom' ? [{ value: 'identified' as const, label: t('huvela.climate.rounds.modes.identified'), description: t('huvela.climate.rounds.modes.identified_help') }] : []),
]);
const audienceItems = computed(() => [
  ...(props.round ? [{ value: 'keep' as const, label: t('huvela.climate.rounds.wizard.audience_keep') }] : []),
  { value: 'employees' as const, label: t('huvela.climate.rounds.wizard.audience_employees') },
  { value: 'custom' as const, label: t('huvela.climate.rounds.wizard.audience_custom') },
]);
const dimensionItems = computed(() => GROUP_DIMENSIONS.map(code => ({
  value: code,
  label: t(`huvela.climate.rounds.dimensions.${code}`),
  description: t(`huvela.climate.rounds.dimensions.${code}_help`),
})));
const dimensionsError = computed(() => {
  if (identityMode.value === 'identified') return null;
  const problem = dimensionsProblem(dimensions.value);
  return problem ? t(`huvela.climate.errors.${problem}`) : null;
});

const preview = useClimateCommand<{ roundDraft: Record<string, unknown> }, AudiencePreviewView>('POST', 'rounds/preview');
const shown = ref<AudiencePreviewView | null>(null);
function draftInput(definition: unknown): Record<string, unknown> {
  return {
    surveyId: props.survey.id,
    ...(props.round ? { roundId: props.round.id } : {}),
    identityMode: identityMode.value,
    audience: definition,
    dimensions: identityMode.value === 'identified' ? [] : dimensions.value,
    unitLevel: unitLevel.value,
    seriesId: seriesId.value || null,
  };
}
let timer: ReturnType<typeof setTimeout> | null = null;
async function refreshPreview(): Promise<void> {
  const definition = audienceDefinition();
  if (!definition || dimensionsError.value) {
    shown.value = null;
    return;
  }
  const result = await preview.run({ roundDraft: draftInput(definition) });
  shown.value = result ?? null;
}
watch([audienceMode, audience, identityMode, dimensions, unitLevel, seriesId, kept], () => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void refreshPreview(), 400);
}, { deep: true, immediate: true });
onBeforeUnmount(() => {
  if (timer) clearTimeout(timer);
});

const create = useClimateCommand<Record<string, unknown>, { id: string }>('POST', 'rounds');
const change = useClimateCommand<Record<string, unknown>, { id: string }>('PATCH', () => `rounds/${props.round?.id ?? ''}`);
const pending = computed(() => create.pending || change.pending);

async function onSubmit(): Promise<void> {
  formError.value = null;
  const definition = audienceDefinition();
  if (!definition) {
    formError.value = t('huvela.climate.rounds.wizard.audience_empty');
    return;
  }
  const opens = instantFromLocal(opensAt.value);
  const closes = instantFromLocal(closesAt.value);
  if (!opens || !closes || !shareOn.value) {
    formError.value = t('huvela.climate.rounds.wizard.dates_required');
    return;
  }
  const input = {
    ...draftInput(definition),
    opensAt: opens,
    closesAt: closes,
    shareOn: shareOn.value,
    comparisonRoundId: standaloneAnonymous.value && comparisonRoundId.value !== NO_COMPARISON ? comparisonRoundId.value : null,
    shareReportingGroup: canShareGroup.value && shareReportingGroup.value,
  };
  const saved = props.round
    ? await change.run(input, { expectedVersion: props.round.version })
    : await create.run(input, { idempotencyKey });
  if (!saved) {
    formError.value = (props.round ? change.message : create.message) ?? null;
    return;
  }
  idempotencyKey = crypto.randomUUID();
  emit('saved', saved.id);
}
</script>

<template>
  <form
    class="flex flex-col gap-8"
    @submit.prevent="onSubmit"
  >
    <ImansFormError
      v-if="formError"
      :message="formError"
    />
    <p class="text-muted">
      {{ t('huvela.climate.rounds.wizard.of_survey', { survey: localized(survey.content.title, locale), number: survey.latest?.number ?? 1 }) }}
    </p>

    <ImansFormSection
      :title="t('huvela.climate.rounds.wizard.who')"
      :description="t('huvela.climate.rounds.wizard.who_help')"
    >
      <URadioGroup
        v-model="identityMode"
        :items="modeItems"
        :legend="t('huvela.climate.rounds.wizard.identity_mode')"
        :disabled="round !== null"
      />
      <URadioGroup
        v-model="audienceMode"
        :items="audienceItems"
        :legend="t('huvela.climate.rounds.wizard.audience')"
      />
      <UButton
        v-if="audienceMode === 'keep'"
        :label="t('huvela.climate.rounds.wizard.audience_change')"
        color="neutral"
        variant="outline"
        class="self-start"
        @click="changeAudience"
      />
      <AudiencePicker
        v-if="audienceMode === 'custom'"
        v-model="audience"
      />
    </ImansFormSection>

    <ImansFormSection
      v-if="identityMode === 'anonymous'"
      :title="t('huvela.climate.rounds.wizard.breakdowns')"
      :description="t('huvela.climate.rounds.wizard.breakdowns_help')"
    >
      <UFormField
        name="dimensions"
        :label="t('huvela.climate.rounds.wizard.dimensions')"
        :error="dimensionsError ?? undefined"
      >
        <UCheckboxGroup
          v-model="dimensions"
          :items="dimensionItems"
        />
      </UFormField>
      <UFormField
        name="unitLevel"
        :label="t('huvela.climate.rounds.wizard.unit_level')"
        :description="t('huvela.climate.rounds.wizard.unit_level_help')"
      >
        <UInputNumber
          v-model="unitLevel"
          :min="0"
          :max="10"
        />
      </UFormField>
      <UCheckbox
        v-if="canShareGroup"
        v-model="shareReportingGroup"
        :label="t('huvela.climate.rounds.wizard.share_reporting_group')"
        :description="t('huvela.climate.rounds.wizard.share_reporting_group_help')"
      />
    </ImansFormSection>

    <ImansFormSection
      :title="t('huvela.climate.rounds.wizard.preview')"
      :description="t('huvela.climate.rounds.wizard.preview_help')"
    >
      <ForecastPanel
        v-if="shown"
        :preview="shown"
      />
      <p
        v-else-if="preview.message"
        class="text-muted"
      >
        {{ preview.message }}
      </p>
      <p
        v-else
        class="text-muted"
      >
        {{ t('huvela.climate.rounds.wizard.preview_waiting') }}
      </p>
    </ImansFormSection>

    <ImansFormSection
      :title="t('huvela.climate.rounds.wizard.when')"
      :description="t('huvela.climate.rounds.wizard.when_help')"
    >
      <div class="grid gap-4 @3xl:grid-cols-3">
        <UFormField
          name="opensAt"
          :label="t('huvela.climate.rounds.fields.opens_at')"
          required
        >
          <UInput
            v-model="opensAt"
            type="datetime-local"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="closesAt"
          :label="t('huvela.climate.rounds.fields.closes_at')"
          required
        >
          <UInput
            v-model="closesAt"
            type="datetime-local"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="shareOn"
          :label="t('huvela.climate.rounds.fields.share_on')"
          :description="t('huvela.climate.rounds.fields.share_on_help')"
          required
        >
          <UInput
            v-model="shareOn"
            type="date"
            class="w-full"
          />
        </UFormField>
      </div>
      <UFormField
        v-if="seriesItems.length > 1"
        name="seriesId"
        :label="t('huvela.climate.rounds.fields.series')"
      >
        <USelect
          v-model="seriesValue"
          class="w-full"
          :items="seriesItems"
        />
      </UFormField>
      <UFormField
        v-if="standaloneAnonymous"
        name="comparisonRoundId"
        :label="t('huvela.climate.rounds.fields.comparison')"
        :description="t('huvela.climate.rounds.fields.comparison_help')"
      >
        <USelect
          v-model="comparisonRoundId"
          class="w-full"
          :items="comparisonItems"
        />
      </UFormField>
    </ImansFormSection>

    <div class="flex justify-end">
      <UButton
        type="submit"
        :label="round ? t('huvela.climate.rounds.wizard.save') : t('huvela.climate.rounds.wizard.schedule')"
        color="primary"
        :loading="pending"
      />
    </div>
  </form>
</template>
