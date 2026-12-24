<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { ChartFrame } from '../../../kernel/visual';

interface RewardLine {
  readonly kind: 'base' | 'fixed' | 'thirteenth' | 'vacation_premium' | 'benefit' | 'variable';
  readonly source: 'contract' | 'estimated' | 'target';
  readonly benefitSource?: 'law' | 'collective_clause' | 'policy' | 'contract';
  readonly amount: string;
  readonly currency: string;
  readonly name?: string;
  readonly names?: Readonly<Record<string, string>>;
  readonly labelKey?: string;
}

interface RewardRow {
  readonly relationshipId: string;
  readonly employer: string;
  readonly lines: readonly RewardLine[];
  readonly contractualComplete: boolean;
  readonly benefits: 'known' | 'partial' | 'unsupported';
}

const key = 'huvela.compensation.rewards';
const { t, locale } = useI18n();
const time = useTimeFormat();
const statement = useHuvelaQuery<{ on: string; rows: readonly RewardRow[] }>('/api/huvela/ui/compensation/me/rewards', { isEmpty: view => view.rows.length === 0 });

function label(line: RewardLine): string {
  if (line.kind === 'variable') return t(`${key}.variable`);
  if (line.labelKey) return t(line.labelKey);
  return line.name ?? line.names?.[locale.value] ?? Object.values(line.names ?? {})[0] ?? t(`${key}.line.${line.kind}`);
}

function money(amount: string | number, currency: string): string {
  const places = typeof amount === 'string' ? (amount.split('.')[1]?.length ?? 0) : 0;
  const formatter = new Intl.NumberFormat(locale.value, { style: 'currency', currency, maximumFractionDigits: Math.max(places, 4) });
  // Intl accepts a decimal string directly; the cast bridges older TS lib declarations.
  return formatter.format(amount as number);
}

const packages = computed(() => (statement.data?.rows ?? []).map((row) => {
  const currency = row.lines[0]?.currency;
  const chartable = currency && row.lines.length > 1 && row.lines.length <= 8 && row.lines.every((line) => {
    const value = Number(line.amount);
    return line.currency === currency && value > 0 && value < 1e10 && (line.amount.split('.')[1]?.length ?? 0) <= 4;
  });
  const names = row.lines.map(label);
  return {
    ...row,
    chart: chartable
      ? {
          data: row.lines.map((line, index) => ({
            component: names.filter(name => name === names[index]).length > 1 ? `${label(line)} (${index + 1})` : label(line),
            amount: Number(line.amount),
          })),
          format: (value: number) => money(value, currency),
        }
      : null,
  };
}));
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t(`${key}.title`)"
      :description="t(`${key}.description`)"
    />
    <HuvelaRegion
      :query="statement"
      :empty="{ icon: 'i-lucide-wallet', title: t(`${key}.empty`) }"
    >
      <template #default="{ data }">
        <p class="text-sm text-muted">
          {{ t(`${key}.as_of`, { date: time.date(data.on) }) }}
        </p>
        <div
          v-for="row in packages"
          :key="row.relationshipId"
          class="flex flex-col gap-3 rounded-md border border-default p-4"
        >
          <h3 class="font-semibold text-highlighted">
            {{ row.employer }}
          </h3>
          <ChartFrame
            v-if="row.chart"
            type="donut"
            index="component"
            :height="200"
            :label="t(`${key}.composition`)"
            :data="row.chart.data"
            :categories="[{ key: 'amount', label: t(`${key}.amount`) }]"
            :format="row.chart.format"
            :info="{ measures: t(`${key}.description`), period: t(`${key}.as_of`, { date: time.date(data.on) }), excludes: t(`${key}.excludes`) }"
            :table="{ caption: t(`${key}.composition`), index: t(`${key}.component`) }"
          />
          <ul
            v-if="row.lines.length"
            class="divide-y divide-default"
          >
            <li
              v-for="(line, index) in row.lines"
              :key="index"
              class="flex min-h-16 items-center justify-between gap-3 py-2"
            >
              <div class="min-w-0 break-words">
                <p class="font-medium text-highlighted">
                  {{ label(line) }}
                </p>
                <p class="text-sm text-muted">
                  {{ t(line.source === 'target' ? `${key}.target` : `${key}.source.${line.source}`) }}
                  <span v-if="line.benefitSource"> · {{ t(`${key}.benefit_source.${line.benefitSource}`) }}</span>
                </p>
              </div>
              <span class="text-end tabular-nums">{{ money(line.amount, line.currency) }}</span>
            </li>
          </ul>
          <p
            v-if="!row.contractualComplete"
            class="text-sm text-muted"
          >
            {{ t(`${key}.incomplete`) }}
          </p>
          <p
            v-if="row.benefits !== 'known'"
            class="text-sm text-muted"
          >
            {{ t(`${key}.${row.benefits === 'partial' ? 'benefits_partial' : 'benefits_unavailable'}`) }}
          </p>
        </div>
      </template>
    </HuvelaRegion>
  </section>
</template>
