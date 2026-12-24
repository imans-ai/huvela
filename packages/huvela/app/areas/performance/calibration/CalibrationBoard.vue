<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { ChartFrame } from '../../../kernel/visual';
import { localized } from '../reviews/form-model';
import TalentPanel from './TalentPanel.vue';
import { type Board, useCalibrationBoard, useCalibrationCommands } from './queries';

const props = defineProps<{ sessionId: string }>();
const { t, locale } = useI18n();
const query = useCalibrationBoard(() => props.sessionId);
const command = useCalibrationCommands();
const selected = ref<string>();
const mode = ref<'overall' | 'potential' | 'return' | 'notes'>();
const newValue = ref<string>();
const proposer = ref<string>();
const reason = ref('');
const open = computed({
  get: () => mode.value !== undefined,
  set: (value: boolean) => {
    if (!value) mode.value = undefined;
  },
});
const labels = (value: string | null, values = query.data?.labels) => {
  const label = values?.find(entry => entry.code === value);
  return label ? localized(label.name, locale.value) : '—';
};
const current = computed(() => query.data?.reviews.find(review => review.id === selected.value));
const ratings = computed(() => (mode.value === 'potential' ? query.data?.potentialLabels : query.data?.labels)?.map(item => ({ value: item.code, label: localized(item.name, locale.value) })) ?? []);
const ordered = computed(() => (query.data?.distribution ?? []).flatMap(band => query.data?.reviews.filter(review => review.overall === band.code) ?? []));
const chart = computed(() => (query.data?.distribution ?? []).map(item => ({ ...item, label: labels(item.code) })));
const percent = (value: number) => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 1 }).format(value / 100);

watch(() => props.sessionId, () => {
  selected.value = undefined;
});

function step(event: KeyboardEvent) {
  if (!['j', 'k'].includes(event.key) || (event.target instanceof HTMLElement && event.target.closest('input,textarea,select,[contenteditable], [role="combobox"]'))) return;
  const index = ordered.value.findIndex(review => review.id === selected.value);
  const target = ordered.value[Math.max(0, Math.min(ordered.value.length - 1, index + (event.key === 'j' ? 1 : -1)))];
  if (target) {
    event.preventDefault();
    selected.value = target.id;
  }
}

function start(value: NonNullable<typeof mode.value>) {
  mode.value = value;
  newValue.value = undefined;
  proposer.value = query.data?.proposers[0]?.id;
  reason.value = value === 'notes' ? query.data?.notes ?? '' : '';
}

async function run(input: Parameters<typeof command.run>[0], version: number) {
  const result = await command.run(input, { expectedVersion: version });
  if (!result) return;
  mode.value = undefined;
  await query.refresh();
}

function submit(data: Board) {
  const sessionId = data.id;
  if (mode.value === 'notes') return run({ action: 'notes', sessionId, notes: reason.value.trim() || null }, data.version);
  if (!current.value || !reason.value.trim()) return;
  const reviewId = current.value.id;
  if (mode.value === 'return') return run({ action: 'sendBack', sessionId, reviewId, reason: reason.value }, data.version);
  if (mode.value && newValue.value && proposer.value) return run({ action: 'decision', sessionId, reviewId, field: mode.value, newValue: newValue.value, proposedBy: proposer.value, justification: reason.value }, data.version);
}
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <div
        class="flex flex-col gap-6"
        @keydown="step"
      >
        <div class="flex flex-wrap items-center gap-3">
          <h2 class="text-lg font-semibold">
            {{ data.name }}
          </h2>
          <UBadge :label="t(`huvela.performance.calibration.states.${data.state}`)" />
          <template v-if="data.facilitates">
            <UButton
              v-if="data.state === 'draft'"
              :label="t('huvela.performance.calibration.open_session')"
              :loading="command.pending"
              @click="run({ action: 'open', sessionId: data.id }, data.version)"
            />
            <template v-if="data.state === 'open'">
              <UButton
                :label="t('huvela.performance.calibration.conclude')"
                :loading="command.pending"
                :disabled="data.reviews.some(row => row.state === 'calibrating' && !row.addressed)"
                @click="run({ action: 'conclude', sessionId: data.id }, data.version)"
              />
              <UButton
                color="neutral"
                variant="outline"
                :label="t('huvela.performance.calibration.notes')"
                @click="start('notes')"
              />
            </template>
          </template>
        </div>
        <ImansFormError :message="command.message ?? null" />
        <p class="text-sm text-muted">
          {{ t('huvela.performance.calibration.own_hidden') }}
        </p>
        <p
          v-if="data.notes"
          class="whitespace-pre-wrap"
        >
          {{ data.notes }}
        </p>
        <ChartFrame
          type="bar"
          index="label"
          :data="chart"
          :label="t('huvela.performance.calibration.distribution')"
          :categories="[{ key: 'actual', label: t('huvela.performance.calibration.actual') }, ...(chart.some(row => row.guideline !== null) ? [{ key: 'guideline', label: t('huvela.performance.calibration.guideline') }] : [])]"
          :info="{ measures: t('huvela.performance.calibration.distribution'), period: data.name, excludes: t('huvela.performance.calibration.guideline_advisory') }"
          :table="{ caption: t('huvela.performance.calibration.distribution'), index: t('huvela.performance.calibration.overall') }"
          :format="percent"
          table-open
        />
        <div class="grid gap-6 @3xl:grid-cols-3">
          <nav
            class="flex flex-col gap-3"
            :aria-label="t('huvela.performance.calibration.reviews')"
            :class="current ? 'hidden @3xl:flex' : ''"
          >
            <p class="text-sm text-muted">
              {{ t('huvela.performance.calibration.reviews') }} <UKbd>j</UKbd> <UKbd>k</UKbd>
            </p>
            <template
              v-for="band in data.distribution"
              :key="band.code"
            >
              <h3 class="font-semibold">
                {{ labels(band.code) }} · {{ band.count }}
              </h3>
              <UButton
                v-for="item in data.reviews.filter(row => row.overall === band.code)"
                :key="item.id"
                class="min-h-16 justify-start"
                :variant="selected === item.id ? 'soft' : 'outline'"
                color="neutral"
                :label="item.displayName"
                @click="selected = item.id"
              />
            </template>
          </nav>
          <section
            v-if="current"
            class="flex flex-col gap-3 @3xl:col-span-2"
          >
            <UButton
              class="@3xl:hidden"
              color="neutral"
              variant="ghost"
              icon="i-lucide-arrow-left"
              :label="t('huvela.performance.calibration.reviews')"
              @click="selected = undefined"
            />
            <h3 class="text-lg font-semibold">
              {{ current.displayName }}
            </h3>
            <div class="flex flex-wrap gap-2">
              <UBadge :label="t('huvela.performance.calibration.suggested', { value: labels(current.suggested) })" />
              <UBadge :label="t('huvela.performance.calibration.decided', { value: labels(current.decided) })" />
              <UBadge :label="t('huvela.performance.calibration.current', { value: labels(current.overall) })" />
              <UBadge
                v-if="current.talent?.potential"
                :label="t('huvela.performance.calibration.potential_value', { value: labels(current.talent.potential, data.potentialLabels) })"
              />
              <UBadge
                v-for="flag in current.flags"
                :key="flag"
                color="neutral"
                :label="t(`huvela.performance.flags.${flag}`)"
              />
            </div>
            <p class="whitespace-pre-wrap">
              {{ current.summary }}
            </p>
            <dl class="flex flex-col gap-2">
              <div
                v-for="section in current.sections"
                :key="section.id"
                class="flex flex-wrap justify-between gap-2"
              >
                <dt>{{ localized(section.title, locale) }}</dt>
                <dd>{{ labels(section.rating) }}</dd>
              </div>
            </dl>
            <ul class="flex flex-col gap-3">
              <li
                v-for="item in current.talent?.trail ?? []"
                :key="item.id"
              >
                <UBadge :label="t(`huvela.performance.calibration.actions.${item.action}`)" />
                <template v-if="item.value">
                  {{ labels(item.previous, item.action === 'potential' ? data.potentialLabels : data.labels) }} → {{ labels(item.value, item.action === 'potential' ? data.potentialLabels : data.labels) }}
                </template>
                <p v-if="item.reason">
                  {{ item.reason }}
                </p>
              </li>
            </ul>
            <div
              v-if="data.facilitates && data.state === 'open' && current.state === 'calibrating'"
              class="flex flex-wrap gap-2"
            >
              <UButton
                :label="t('huvela.performance.calibration.change_overall')"
                @click="start('overall')"
              />
              <UButton
                v-if="current.talent?.potential"
                :label="t('huvela.performance.calibration.change_potential')"
                @click="start('potential')"
              />
              <UButton
                v-if="!current.addressed"
                color="neutral"
                variant="outline"
                :label="t('huvela.performance.calibration.confirm')"
                @click="run({ action: 'confirm', sessionId: data.id, reviewId: current.id }, data.version)"
              />
              <UButton
                color="neutral"
                variant="outline"
                :label="t('huvela.performance.calibration.return')"
                @click="start('return')"
              />
            </div>
          </section>
        </div>
        <TalentPanel
          v-if="data.matrixId && data.reviews.some(row => row.talent)"
          :session-id="data.id"
        />
        <ImansFormSlideover
          v-model:open="open"
          form-id="calibration-decision"
          :title="t(`huvela.performance.calibration.actions.${mode ?? 'overall'}`)"
          :submit-label="t('huvela.performance.calibration.save')"
          :loading="command.pending"
        >
          <form
            id="calibration-decision"
            class="flex flex-col gap-4"
            @submit.prevent="submit(data)"
          >
            <template v-if="mode === 'overall' || mode === 'potential'">
              <UFormField :label="t('huvela.performance.calibration.new_rating')">
                <USelect
                  v-model="newValue"
                  :items="ratings"
                  class="w-full"
                />
              </UFormField>
              <UFormField :label="t('huvela.performance.calibration.proposer')">
                <USelect
                  v-model="proposer"
                  :items="data.proposers.map(person => ({ value: person.id, label: person.name }))"
                  class="w-full"
                />
              </UFormField>
            </template>
            <UFormField
              :label="t(mode === 'notes' ? 'huvela.performance.calibration.notes' : 'huvela.performance.calibration.justification')"
              :description="mode === 'notes' ? t('huvela.performance.calibration.notes_hint') : t('huvela.performance.conclusion.sensitive')"
            >
              <UTextarea
                v-model="reason"
                class="w-full"
                :required="mode !== 'notes'"
                :maxlength="5000"
              />
            </UFormField>
            <ImansFormError :message="command.message ?? null" />
          </form>
        </ImansFormSlideover>
      </div>
    </template>
  </HuvelaRegion>
</template>
