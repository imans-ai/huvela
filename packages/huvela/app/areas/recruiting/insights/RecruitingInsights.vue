<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { ChartFrame } from '../../../kernel/visual';

type Values = Record<string, unknown>;
interface Report {
  readonly kind: 'report';
  readonly funnel: readonly Values[];
  readonly fill: readonly Values[];
  readonly sources: readonly Values[];
  readonly reasons: { readonly reasons: readonly Values[]; readonly notInformed: number };
  readonly ageing: readonly Values[];
  readonly load: readonly Values[];
}
interface Release {
  readonly outcome: string;
  readonly erased: boolean;
  readonly standing: { readonly period: string } | null;
  readonly cells: readonly { readonly category: string | null; readonly by: string | null; readonly count: number | null }[];
}

const { t, te } = useI18n();
const k = (part: string) => `huvela.recruiting.insights.${part}`;
const query = useHuvelaQuery<Report | { kind: 'no_scope' }>('/api/huvela/ui/recruiting/insights');
const diversity = useHuvelaCommand<{ period: string; dimension: string }, Release>('POST', '/api/huvela/ui/recruiting/diversity');
const period = ref('');
const release = ref<Release | null>(null);
const periodValid = computed(() => /^\d{4}-Q[1-4]$/.test(period.value));
const stage = (code: unknown) => {
  const key = `huvela.recruiting.configuration.stage_kinds.${String(code)}`;
  return te(key) ? t(key) : String(code ?? '');
};

function charts(data: Report) {
  return [
    { key: 'funnel', rows: data.funnel.map(row => ({ ...row, label: stage(row.kind) })), values: ['entered', 'reached'] },
    { key: 'fill', rows: data.fill.map(row => ({ ...row, label: String(row.title) })), values: ['medianDays'] },
    { key: 'sources', rows: data.sources.map(row => ({ ...row, label: String(row.source) })), values: ['candidacies', 'interviews', 'offers', 'hires'] },
    { key: 'reasons', rows: data.reasons.reasons.map((row) => {
      const reason = `huvela.recruiting.configuration.close_reasons.${String(row.code)}`;
      const outcome = t(`huvela.recruiting.configuration.outcomes.${String(row.outcome)}`);
      const name = row.name ?? (te(reason) ? t(reason) : t(k('unknown_reason')));
      return { ...row, label: `${outcome} · ${String(name)}` };
    }), values: ['count'] },
    { key: 'ageing', rows: data.ageing.map((row, index) => ({ ...row, label: `${String(row.title)} · ${index + 1}` })), values: ['days'] },
    { key: 'load', rows: data.load.map(row => ({ ...row, label: String(row.title) })), values: ['active', 'recruiters'] },
  ];
}

const diversityRows = computed(() => (release.value?.cells ?? []).map((cell, index) => ({ index: String(index), label: [cell.by && stage(cell.by), cell.category ?? t(k('total'))].filter(Boolean).join(' · '), count: cell.count })));
const suppressed = computed(() => diversityRows.value.filter(row => row.count === null).map(row => ({ index: row.index, reason: t(k('suppressed')) })));
async function readDiversity() {
  release.value = null;
  release.value = await diversity.run({ period: period.value, dimension: 'self_identification.race' }) ?? null;
}
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <ImansPageIntro
        v-if="data.kind === 'no_scope'"
        icon="i-lucide-chart-column"
        :title="t('huvela.recruiting.nav.insights')"
        :description="t(k('no_scope'))"
      />
      <div
        v-else
        class="flex flex-col gap-6"
      >
        <ChartFrame
          v-for="chart in charts(data)"
          :key="chart.key"
          type="bar"
          index="label"
          :data="chart.rows"
          :categories="chart.values.map((key) => ({ key, label: t(k(key)) }))"
          :label="t(k(chart.key))"
          :info="{ measures: t(k(`${chart.key}_description`)), period: t(k('current')), excludes: t(k('excluded')) }"
          :table="{ caption: t(k(chart.key)), index: t(k('group')) }"
          :state="chart.rows.length ? 'ready' : 'empty'"
          table-open
        />
        <p>{{ t(k('not_informed'), { count: data.reasons.notInformed }) }}</p>
        <section class="flex flex-col gap-3">
          <ImansSectionHeader :title="t(k('diversity'))" />
          <form
            class="flex flex-col items-start gap-3"
            @submit.prevent="readDiversity"
          >
            <UFormField :label="t(k('quarter'))">
              <UInput
                v-model="period"
                placeholder="2026-Q3"
              />
            </UFormField>
            <UButton
              type="submit"
              :label="t(k('release'))"
              :loading="diversity.pending"
              :disabled="!periodValid"
            />
          </form>
          <UAlert
            v-if="diversity.message"
            color="error"
            :title="diversity.message"
          />
          <p v-if="release?.standing">
            {{ t(k('standing'), { period: release.standing.period }) }}
          </p>
          <p v-if="release && (release.erased || release.outcome === 'withheld')">
            {{ t(k('withheld')) }}
          </p>
          <ChartFrame
            v-if="diversityRows.length"
            type="bar"
            index="index"
            :data="diversityRows"
            :format-index="(value) => diversityRows.find((row) => row.index === value)?.label ?? ''"
            :categories="[{ key: 'count', label: t(k('count')) }]"
            :label="t(k('diversity'))"
            :info="{ measures: t(k('diversity_description')), period, excludes: t(k('excluded')) }"
            :suppressed="suppressed"
            :table="{ caption: t(k('diversity')), index: t(k('group')) }"
            table-open
          />
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
