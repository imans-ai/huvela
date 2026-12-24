<script setup lang="ts">
/**
 * The Explanation of a cell, reachable from every cell: the Metric and the version of its
 * Definition, the formula in words and, for a cell with a value, its components; the period and how
 * it was cut; the scope, always within the viewer's access and never saying by how much; dimensions
 * and filters; the sources with their versions, closure and coverage; what was left out; when it
 * was calculated; the disclosure rule; and a link to the catalogue. A cell without a value shows
 * its reason and no components.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../time';
import { formatValue } from './cells';
import SuppressedCell from './SuppressedCell.vue';
import type { Explanation, MetricCell } from './types';

const props = withDefaults(defineProps<{
  explanation: Explanation | null;
  cell: MetricCell | null;
  /** The scope in words ("Operações", "Taruvel Indústria"), as the page names it. */
  scopeLabel?: string | null;
  /** Names of dimension values (unit ids to unit names), as the page knows them. */
  valueLabel?: (dimension: string, value: string | null) => string;
}>(), { scopeLabel: null, valueLabel: undefined });

const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const format = useTimeFormat();

const metric = computed(() => props.explanation?.metric ?? null);
const title = computed(() => (metric.value ? t(metric.value.labelKey) : t('huvela.analytics.explanation.title')));
const value = computed(() => {
  if (!props.cell || !props.explanation || props.cell.value === null) return null;
  return formatValue(props.cell.value, props.explanation.formula.unit, locale.value);
});

const valueText = (dimension: string, code: string | null) => (props.valueLabel ? props.valueLabel(dimension, code) : code ?? t('huvela.analytics.explanation.unknown_value'));

const coordinates = computed(() => Object.entries(props.cell?.coordinates ?? {}).map(([code, item]) => {
  const dimension = props.explanation?.dimensions.find(entry => entry.code === code);
  return { code, label: dimension ? t(dimension.labelKey) : code, value: valueText(code, item) };
}));

const components = computed(() => {
  const parts = props.cell?.components;
  if (!parts || props.cell?.state !== 'value') return [];
  const out = [{ key: 'numerator', label: t('huvela.analytics.explanation.numerator'), value: parts.numerator }];
  if (parts.denominator !== null) out.push({ key: 'denominator', label: t('huvela.analytics.explanation.denominator'), value: parts.denominator });
  if (parts.days !== null) out.push({ key: 'days', label: t('huvela.analytics.explanation.days'), value: parts.days });
  return out.map(item => ({ ...item, text: new Intl.NumberFormat(locale.value, { maximumFractionDigits: 4 }).format(item.value) }));
});

const scopeText = computed(() => {
  const scope = props.explanation?.scope.scope;
  if (!scope) return '';
  const kind = t(`huvela.analytics.scope.kinds.${scope.kind}`);
  return props.scopeLabel ? t('huvela.analytics.explanation.scope_named', { kind, name: props.scopeLabel }) : t('huvela.analytics.explanation.scope', { kind });
});

const knowledge = computed(() => {
  const item = props.explanation?.knowledge;
  if (!item || item.kind === 'current') return t('huvela.analytics.explanation.current_knowledge');
  return t('huvela.analytics.explanation.as_known_at', { at: format.instant(item.at) });
});

const filters = computed(() => Object.entries(props.explanation?.filters ?? {}).map(([code, values]) => {
  const dimension = props.explanation?.dimensions.find(entry => entry.code === code);
  return { code, label: dimension ? t(dimension.labelKey) : code, values: values.map(item => valueText(code, item)).join(', ') };
}));

const catalogueHref = computed(() => (metric.value ? `/huvela/insights/catalogue/${encodeURIComponent(metric.value.code)}` : null));
</script>

<template>
  <USlideover
    v-model:open="open"
    :title="title"
    :description="metric ? t(metric.formulaKey) : undefined"
  >
    <template #body>
      <div
        v-if="explanation"
        class="flex flex-col gap-6 text-sm"
      >
        <section class="flex flex-col gap-2">
          <div
            v-if="cell"
            class="flex flex-wrap items-center gap-2"
          >
            <span
              v-if="value !== null"
              class="text-2xl font-semibold text-highlighted"
            >{{ value }}</span>
            <SuppressedCell
              v-else
              :state="cell.state"
              :reason="cell.reason"
            />
            <UBadge
              v-if="cell.provisional"
              color="neutral"
              variant="subtle"
              icon="i-lucide-hourglass"
              :label="t('huvela.analytics.explanation.provisional')"
            />
          </div>
          <dl
            v-if="coordinates.length > 0"
            class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1"
          >
            <template
              v-for="item in coordinates"
              :key="item.code"
            >
              <dt class="text-muted">
                {{ item.label }}
              </dt>
              <dd>{{ item.value }}</dd>
            </template>
          </dl>
        </section>

        <section
          v-if="components.length > 0"
          class="flex flex-col gap-2"
        >
          <h3 class="font-medium text-highlighted">
            {{ t('huvela.analytics.explanation.components') }}
          </h3>
          <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <template
              v-for="item in components"
              :key="item.key"
            >
              <dt class="text-muted">
                {{ item.label }}
              </dt>
              <dd>{{ item.text }}</dd>
            </template>
          </dl>
        </section>

        <section class="flex flex-col gap-2">
          <h3 class="font-medium text-highlighted">
            {{ t('huvela.analytics.explanation.what_was_counted') }}
          </h3>
          <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt class="text-muted">
              {{ t('huvela.analytics.explanation.period') }}
            </dt>
            <dd>
              {{ t('huvela.analytics.explanation.period_value', { from: format.date(explanation.period.from), to: format.date(explanation.period.to), granularity: t(`huvela.analytics.granularities.${explanation.granularity}`) }) }}
            </dd>
            <template v-if="explanation.referenceDate">
              <dt class="text-muted">
                {{ t('huvela.analytics.explanation.reference_date') }}
              </dt>
              <dd>{{ t('huvela.analytics.explanation.bucket_end') }}</dd>
            </template>
            <dt class="text-muted">
              {{ t('huvela.analytics.explanation.scope_label') }}
            </dt>
            <dd>{{ scopeText }}</dd>
            <dt class="text-muted">
              {{ t('huvela.analytics.explanation.knowledge') }}
            </dt>
            <dd>{{ knowledge }}</dd>
            <template
              v-for="item in filters"
              :key="item.code"
            >
              <dt class="text-muted">
                {{ item.label }}
              </dt>
              <dd>{{ item.values }}</dd>
            </template>
          </dl>
          <p
            v-if="metric?.exclusionsKey"
            class="text-muted"
          >
            {{ t(metric.exclusionsKey) }}
          </p>
          <p
            v-for="item in explanation.exclusions"
            :key="item.code"
            class="text-muted"
          >
            {{ t(item.labelKey ?? `huvela.analytics.explanation.exclusions.${item.code}`, { count: item.count }, item.count) }}
          </p>
        </section>

        <section class="flex flex-col gap-2">
          <h3 class="font-medium text-highlighted">
            {{ t('huvela.analytics.explanation.sources') }}
          </h3>
          <ul class="flex flex-col gap-2">
            <li
              v-for="source in explanation.sources"
              :key="source.code"
              class="flex flex-col gap-1"
            >
              <span>{{ t('huvela.analytics.explanation.source', { code: source.code, version: source.version }) }}</span>
              <span
                v-if="source.closedThrough"
                class="text-muted"
              >{{ t('huvela.analytics.explanation.closed_through', { date: format.date(source.closedThrough) }) }}</span>
              <span
                v-else
                class="text-muted"
              >{{ t('huvela.analytics.explanation.not_closed') }}</span>
              <span
                v-if="source.completeSince"
                class="text-muted"
              >{{ t('huvela.analytics.explanation.complete_since', { date: format.date(source.completeSince) }) }}</span>
              <span
                v-for="note in source.coverageNotes"
                :key="note"
                class="text-muted"
              >{{ t(note) }}</span>
              <span
                v-if="source.excludesKey"
                class="text-muted"
              >{{ t(source.excludesKey) }}</span>
            </li>
          </ul>
        </section>

        <section class="flex flex-col gap-2">
          <h3 class="font-medium text-highlighted">
            {{ t('huvela.analytics.explanation.definition') }}
          </h3>
          <p>{{ t('huvela.analytics.explanation.version', { version: explanation.metric.version }) }} · {{ t(explanation.metric.changelogKey) }}</p>
          <p class="text-muted">
            {{ t(`huvela.analytics.tiers_help.${explanation.disclosure.tier}`) }}
            <template v-if="explanation.disclosure.minimum !== null">
              {{ t('huvela.analytics.explanation.minimum', { minimum: explanation.disclosure.minimum }) }}
            </template>
          </p>
          <p class="text-muted">
            {{ t('huvela.analytics.explanation.calculated_at', { at: format.instant(explanation.freshness.calculatedAt) }) }}
          </p>
          <UButton
            v-if="catalogueHref"
            :to="catalogueHref"
            variant="link"
            color="neutral"
            icon="i-lucide-book-open"
            :label="t('huvela.analytics.explanation.open_catalogue')"
            class="self-start px-0"
          />
        </section>
      </div>
    </template>
  </USlideover>
</template>
