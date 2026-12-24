<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useAccess } from '../../../kernel/access';
import { type PeriodChoice, type StandardScope, PeriodPicker, ScopePicker, lastMonths } from '../../../kernel/analytics';
import { HuvelaRegion } from '../../../kernel/screens';
import ExplorerResults from './ExplorerResults.vue';
import { type Display, type Exploration, type ExplorerQuery, copy, useExplore, useExplorerOptions, useRetain, useSaveView } from './queries';

const options = useExplorerOptions();
const run = useExplore();
const save = useSaveView();
const retain = useRetain();
const { t, te } = useI18n();
const { mayUse } = useAccess();
const metrics = ref<string[]>(['people.headcount']);
const dimensions = ref<string[]>([]);
const filters = ref<{ dimension: string; values: string }[]>([]);
const display = ref<Display>('table');
const scope = ref<StandardScope>({ kind: 'organization' });
const other = ref<StandardScope>({ kind: 'organization' });
const comparison = ref<'none' | 'previous_period' | 'same_period_last_year' | 'scope'>('none');
const period = ref<PeriodChoice>({ period: lastMonths(new Date().toISOString().slice(0, 10), 12), granularity: 'month' });
const result = shallowRef<Exploration>();
const executed = shallowRef<ExplorerQuery>();
const title = ref('');
const reason = ref('');
const stored = ref<string[]>([]);

const selectedMetrics = computed(() => options.data?.metrics.filter(({ code }) => metrics.value.includes(code)) ?? []);
const metricChoices = computed(() => (options.data?.metrics ?? []).map(({ code, labelKey, grain }) => ({
  value: code, label: t(labelKey), disabled: !metrics.value.includes(code) && (metrics.value.length >= 2 || selectedMetrics.value.some(metric => metric.grain !== grain)),
})));
function coordinateOptions(field: 'dimensions' | 'filters') {
  const selected = selectedMetrics.value;
  return (selected[0]?.[field] ?? []).filter(code => selected.every(metric => metric[field].includes(code))).map((value) => {
    const key = `huvela.analytics.dimensions.${value}`;
    return { value, label: te(key) ? t(key) : value, disabled: field === 'dimensions' && dimensions.value.length >= 2 && !dimensions.value.includes(value) };
  });
}
const labelMaps = computed(() => ({ legal_entity: options.data?.legalEntities ?? [], establishment: options.data?.establishments ?? [], unit: options.data?.units ?? [] }));
watch(metrics, () => {
  dimensions.value = [];
  filters.value = [];
});
watch(scope, () => {
  comparison.value = 'none';
});

async function evaluate() {
  const input: ExplorerQuery = {
    metrics: [...metrics.value], dimensions: [...dimensions.value], scope: scope.value, ...period.value, display: display.value,
    filters: Object.fromEntries(filters.value.map(({ dimension, values }) => [dimension, values.split(',').map(value => value.trim()).filter(Boolean)])),
    compare: comparison.value === 'none' ? null : comparison.value === 'scope' ? { scope: other.value } : comparison.value,
  };
  result.value = undefined;
  executed.value = undefined;
  stored.value = [];
  const answer = await run.run(input);
  if (answer) {
    result.value = answer;
    executed.value = input;
  }
}
async function saveCurrent() {
  if (!executed.value) return;
  const saved = await save.run({ title: title.value, query: executed.value }, { idempotencyKey: crypto.randomUUID() });
  if (saved) await navigateTo(`/huvela/insights/views/${saved.id}`);
}
async function retainCurrent(mode: 'freeze' | 'export') {
  if (!executed.value) return;
  const answer = await retain.run({ query: executed.value, mode, reason: reason.value });
  if (!answer) return;
  stored.value = answer.items.map(({ id }) => id);
  for (const { csv, metric, id } of answer.items) {
    if (!csv) continue;
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${metric}-${id}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
</script>

<template>
  <HuvelaRegion :query="options">
    <template #default="{ data }">
      <div class="flex flex-col gap-5">
        <ImansSectionHeader
          :title="t(`${copy}.heading`)"
          :description="t(`${copy}.intro`)"
        />
        <div class="grid gap-4 @3xl:grid-cols-2">
          <UFormField :label="t(`${copy}.metrics`)">
            <USelectMenu
              v-model="metrics"
              multiple
              value-key="value"
              :items="metricChoices"
              class="w-full"
            />
          </UFormField>
          <UFormField :label="t(`${copy}.dimensions`)">
            <USelectMenu
              v-model="dimensions"
              multiple
              value-key="value"
              :items="coordinateOptions('dimensions')"
              class="w-full"
            />
          </UFormField>
          <ScopePicker
            v-model="scope"
            :legal-entities="data.legalEntities"
            :establishments="data.establishments"
            :units="data.units"
          />
          <UFormField :label="t(`${copy}.display`)">
            <USelect
              v-model="display"
              :items="(['table', 'line', 'bar'] as const).map(value => ({ value, label: t(`${copy}.${value}`) }))"
            />
          </UFormField>
          <UFormField :label="t(`${copy}.comparison`)">
            <USelect
              v-model="comparison"
              :items="(['none', 'previous_period', 'same_period_last_year', 'scope'] as const).filter(value => value !== 'scope' || scope.kind !== 'organization').map(value => ({ value, label: t(`${copy}.${value}`) }))"
            />
          </UFormField>
          <ScopePicker
            v-if="comparison === 'scope'"
            v-model="other"
            :label="t(`${copy}.scope`)"
            :legal-entities="scope.kind === 'legal_entity' ? data.legalEntities.filter(option => option.id !== ('id' in scope ? scope.id : '')) : []"
            :establishments="scope.kind === 'establishment' ? data.establishments.filter(option => option.id !== ('id' in scope ? scope.id : '')) : []"
            :units="scope.kind === 'unit' ? data.units.filter(option => option.id !== ('id' in scope ? scope.id : '')) : []"
          />
        </div>
        <PeriodPicker v-model="period" />
        <div
          v-for="(filter, index) in filters"
          :key="index"
          class="flex flex-wrap items-end gap-2"
        >
          <UFormField :label="t(`${copy}.filter_dimension`)">
            <USelect
              v-model="filter.dimension"
              :items="coordinateOptions('filters').filter(({ value }) => value === filter.dimension || !filters.some(item => item.dimension === value))"
            />
          </UFormField>
          <UFormField :label="t(`${copy}.filter_values`)">
            <UInput v-model="filter.values" />
          </UFormField>
          <UButton
            color="neutral"
            variant="ghost"
            @click="filters.splice(index, 1)"
          >
            {{ t(`${copy}.remove`) }}
          </UButton>
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-if="coordinateOptions('filters').length > filters.length && filters.length < 3"
            color="neutral"
            variant="outline"
            @click="filters.push({ dimension: coordinateOptions('filters').find(({ value }) => !filters.some(item => item.dimension === value))?.value ?? '', values: '' })"
          >
            {{ t(`${copy}.add_filter`) }}
          </UButton>
          <UButton
            :loading="run.pending"
            :disabled="metrics.length < 1 || metrics.length > 2 || dimensions.length > 2 || filters.some(item => !item.values.trim())"
            @click="evaluate"
          >
            {{ t(`${copy}.run`) }}
          </UButton>
        </div>
        <ImansFormError
          v-if="run.message"
          :message="run.message"
        />
        <ExplorerResults
          v-if="result"
          :result="result"
          :labels="labelMaps"
        />
        <div
          v-if="executed"
          class="flex flex-wrap items-end gap-3"
        >
          <UFormField :label="t(`${copy}.title`)">
            <UInput
              v-model="title"
              maxlength="120"
            />
          </UFormField>
          <UButton
            :disabled="!title.trim()"
            :loading="save.pending"
            @click="saveCurrent"
          >
            {{ t(`${copy}.save_view`) }}
          </UButton>
          <template v-if="mayUse('huvela.insights.export')">
            <UFormField :label="t(`${copy}.reason`)">
              <UInput
                v-model="reason"
                maxlength="500"
              />
            </UFormField>
            <UButton
              :loading="retain.pending"
              :disabled="!reason.trim()"
              variant="outline"
              @click="retainCurrent('freeze')"
            >
              {{ t(`${copy}.freeze`) }}
            </UButton>
            <UButton
              :loading="retain.pending"
              variant="outline"
              @click="retainCurrent('export')"
            >
              {{ t(`${copy}.export`) }}
            </UButton>
          </template>
        </div>
        <ImansFormError
          v-if="save.message || retain.message"
          :message="save.message ?? retain.message"
        />
        <p
          v-if="stored.length"
          role="status"
        >
          {{ t(`${copy}.stored`, { ids: stored.join(', ') }) }}
        </p>
      </div>
    </template>
  </HuvelaRegion>
</template>
