<script setup lang="ts">
import { ChartFrame } from '../../../kernel/visual';
import { type OfficialFigure, figureCopy as copy } from './index';

defineProps<{ figure: OfficialFigure }>();
const { t, te, n } = useI18n();
const label = (key: string) => te(`${copy}.facts.${key}`) ? t(`${copy}.facts.${key}`) : key;
const value = (raw: unknown) => typeof raw === 'number'
  ? n(raw)
  : raw === null
    ? '—'
    : te(`${copy}.values.${String(raw)}`) ? t(`${copy}.values.${String(raw)}`) : String(raw);
</script>

<template>
  <div class="flex min-w-0 flex-col gap-4">
    <p>{{ figure.legalBasis }} · {{ figure.date }}</p>
    <p>{{ t(`${copy}.states.${figure.memory.status}`) }}</p>
    <dl class="grid gap-2 @3xl:grid-cols-2">
      <div
        v-for="(raw, key) in figure.memory.facts ?? {}"
        :key="key"
      >
        <dt class="text-sm text-muted">
          {{ label(key) }}
        </dt>
        <dd>{{ value(raw) }}</dd>
      </div>
    </dl>
    <ChartFrame
      v-if="figure.memory.breakdown?.length"
      type="bar"
      :data="figure.memory.breakdown"
      index="establishment"
      :label="t(`${copy}.breakdown`)"
      :categories="[{ key: 'employeeBase', label: label('employeeBase') }, { key: 'apprentices', label: label('apprentices') }]"
      :info="{ measures: t(`${copy}.breakdown`), period: figure.date, excludes: t(`${copy}.states.needs_review`) }"
      :table="{ caption: t(`${copy}.breakdown`), index: label('establishment') }"
      table-open
    />
    <UButton
      :to="figure.href"
      variant="link"
      class="self-start"
    >
      {{ t(`${copy}.owner`) }}
    </UButton>
  </div>
</template>
