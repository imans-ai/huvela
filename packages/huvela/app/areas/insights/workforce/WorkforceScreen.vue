<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ScopeOption, StandardScope } from '../../../kernel/analytics';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const copy = 'huvela.insights.workforce';
const { t, n } = useI18n();
const base = '/api/huvela/ui/insights/workforce';
const month = ref(new Date().toISOString().slice(0, 7));
const selectedScope = ref('');
const selectedRow = ref('');
const chosenLines = ref<string[]>([]);
const scopes = useHuvelaQuery<{ organization: boolean; legalEntities: ScopeOption[]; units: ScopeOption[] }>(`${base}/scopes`);
const scopesList = computed(() => {
  const data = scopes.data;
  return [
    ...(data?.organization ? [{ value: 'organization', label: t('huvela.analytics.scope.kinds.organization') }] : []),
    ...(data?.legalEntities ?? []).map(({ id, label }) => ({ value: `legal_entity:${id}`, label })),
    ...(data?.units ?? []).map(({ id, label }) => ({ value: `unit:${id}`, label })),
  ];
});
const scopeValue = computed(() => selectedScope.value || scopesList.value[0]?.value || 'organization');
const scope = computed<StandardScope>(() => {
  const [kind, id] = scopeValue.value.split(':');
  return id && (kind === 'unit' || kind === 'legal_entity') ? { kind, id } : { kind: 'organization' };
});
const monthDate = computed(() => `${month.value}-01`);
type Bucket = 'plan' | 'actual' | 'arriving' | 'committed' | 'openToHire' | 'hires' | 'exits' | 'transfers';
type Row = Record<Bucket, string | null> & { label: string | null; keyId: string | null; legalEntityId: string; headcount: number | null };
interface Bridge { versionId: string | null; asOf: string; rows: Row[]; positionLines: { id: string; keyId: string; plannedFte: string }[] }
const bridge = useHuvelaQuery<Bridge>(base, { query: () => ({ ...scope.value, month: monthDate.value }), isEmpty: data => data.rows.length === 0 });
const create = useHuvelaCommand<{ versionId: string; month: string; scope: StandardScope; lineIds: string[] }, { created: number }>('POST', `${base}/positions`);
const created = ref<number>();
const rowKey = (row: Row) => `${row.legalEntityId}:${row.keyId ?? ''}`;
const rowName = (row: Row) => row.label ?? t(`${copy}.unassigned`);
const row = computed(() => bridge.data?.rows.find(item => rowKey(item) === selectedRow.value) ?? bridge.data?.rows[0]);
const rowOptions = computed(() => (bridge.data?.rows ?? []).map(item => ({ value: rowKey(item), label: rowName(item) })));
const activeRow = computed({
  get: () => row.value ? rowKey(row.value) : undefined,
  set: (key) => {
    selectedRow.value = key ?? '';
  },
});
const activeScope = computed({
  get: () => scopeValue.value,
  set: (key) => {
    selectedScope.value = key;
  },
});
const lines = computed(() => (bridge.data?.positionLines ?? []).map((line, index) => ({
  value: line.id,
  label: t(`${copy}.line`, { n: index + 1, key: bridge.data?.rows.find(item => item.keyId === line.keyId)?.label ?? t(`${copy}.unassigned`), fte: n(Number(line.plannedFte)) }),
})));
const display = (value: string | null) => value === null ? '—' : n(Number(value), { maximumFractionDigits: 6 });
const buckets: readonly Bucket[] = ['plan', 'actual', 'arriving', 'committed', 'openToHire', 'hires', 'exits', 'transfers'];
const chart = computed(() => {
  const data = row.value;
  if (!data || data.plan === null || data.actual === null || data.openToHire === null) return null;
  const plan = Number(data.plan);
  const actual = plan - Number(data.actual);
  const arriving = actual - Number(data.arriving);
  const gap = Number(data.openToHire);
  const low = Math.min(0, plan, actual, arriving, gap);
  const high = Math.max(0, plan, actual, arriving, gap);
  const point = (value: number) => 145 - (value - low) * 130 / (high - low || 1);
  const steps = [[0, plan], [plan, actual], [actual, arriving], [arriving, gap], [0, gap]];
  return { zero: point(0), bars: steps.map(([from = 0, to = 0], i) => ({ x: 16 + i * 96, y: Math.min(point(from), point(to)), height: Math.max(1, Math.abs(point(from) - point(to))) })) };
});

async function submit() {
  const versionId = bridge.data?.versionId;
  const lineIds = chosenLines.value.filter(id => lines.value.some(line => line.value === id));
  if (!versionId || !lineIds.length) return;
  const result = await create.run({ versionId, month: monthDate.value, scope: scope.value, lineIds });
  if (result) {
    created.value = result.created;
    chosenLines.value = [];
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-col gap-3 @3xl:flex-row">
      <UFormField :label="t(`${copy}.month`)">
        <UInput
          v-model="month"
          type="month"
        />
      </UFormField>
      <UFormField :label="t('huvela.analytics.scope.label')">
        <USelect
          v-model="activeScope"
          :items="scopesList"
        />
      </UFormField>
    </div>
    <HuvelaRegion
      :query="bridge"
      :empty="{ title: t(`${copy}.empty`) }"
    >
      <div
        v-if="row"
        class="flex flex-col gap-4"
      >
        <UFormField :label="t(`${copy}.key`)">
          <USelect
            v-model="activeRow"
            :items="rowOptions"
          />
        </UFormField>
        <p v-if="row.plan === null">
          {{ t(`${copy}.noPlan`) }}
        </p>
        <div
          v-if="chart"
          class="hidden max-w-3xl @3xl:block"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 480 156"
          >
            <path
              :d="`M0,${chart.zero}H480`"
              stroke="var(--ui-border)"
            />
            <rect
              v-for="(bar, i) in chart.bars"
              :key="bar.x"
              :x="bar.x"
              :y="bar.y"
              :height="bar.height"
              width="64"
              :fill="`var(--chart-${i + 1}, var(--ui-text-muted))`"
            />
          </svg>
          <div class="grid grid-cols-5 gap-2 text-center text-sm">
            <span
              v-for="bucket in buckets.slice(0, 5)"
              :key="bucket"
            >{{ t(`${copy}.buckets.${bucket}`) }}</span>
          </div>
        </div>
        <dl class="grid gap-2 @3xl:grid-cols-4">
          <div
            v-for="bucket in buckets"
            :key="bucket"
            class="flex justify-between gap-3 rounded-lg border border-default p-3 @3xl:flex-col"
          >
            <dt>{{ t(`${copy}.buckets.${bucket}`) }}</dt>
            <dd class="font-semibold tabular-nums">
              {{ display(row[bucket]) }} {{ t(`${copy}.fte`) }}
            </dd>
          </div>
          <div
            v-if="row.headcount !== null"
            class="flex justify-between gap-3 rounded-lg border border-default p-3 @3xl:flex-col"
          >
            <dt>{{ t(`${copy}.headcount`) }}</dt>
            <dd class="font-semibold tabular-nums">
              {{ n(row.headcount) }}
            </dd>
          </div>
        </dl>
        <details>
          <summary>{{ t(`${copy}.explanation`) }}</summary>
          <p class="mt-2">
            {{ t(`${copy}.formula`) }}
          </p>
          <p class="mt-2">
            {{ t(`${copy}.excluded`) }}
          </p>
        </details>
        <div
          v-if="lines.length"
          class="flex flex-col gap-3"
        >
          <UFormField :label="t(`${copy}.positionLines`)">
            <USelectMenu
              v-model="chosenLines"
              multiple
              value-key="value"
              :items="lines"
              class="w-full @3xl:w-96"
            />
          </UFormField>
          <UButton
            class="self-start"
            :disabled="!chosenLines.length"
            :loading="create.pending"
            @click="submit"
          >
            {{ t(`${copy}.create`) }}
          </UButton>
          <p
            v-if="create.failure"
            role="alert"
          >
            {{ create.message }}
          </p>
          <p
            v-if="created !== undefined"
            role="status"
          >
            {{ t(`${copy}.created`, created) }}
          </p>
        </div>
      </div>
    </HuvelaRegion>
  </div>
</template>
