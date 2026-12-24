<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { DiffPane } from '../../../kernel/visual';

const props = defineProps<{ journeyId: string }>();
const { t } = useI18n();
const key = 'huvela.journeys.moves';
type Line = { label: string; action: 'keep' | 'return' | 'add' | 'carry_over'; quantity: number };
const kit = useHuvelaQuery<Line[] | null>('/api/huvela/ui/journeys/move-kit', { query: () => ({ journeyId: props.journeyId }) });
const label = (line: Line) => t(`${key}.line`, { name: line.label, quantity: line.quantity });
const rows = (lines: Line[]) => lines.map(line => ({
  label: label(line), changed: line.action !== 'keep', before: line.action === 'add' ? null : t(`${key}.held`), after: t(`${key}.actions.${line.action}`),
}));
</script>

<template>
  <UCard>
    <template #header>
      <h2 class="font-semibold">
        {{ t(`${key}.title`) }}
      </h2>
      <p class="text-sm text-muted">
        {{ t(`${key}.description`) }}
      </p>
    </template>
    <HuvelaRegion :query="kit">
      <template #default="{ data }">
        <div
          v-if="data?.length"
          class="@container"
        >
          <div class="hidden @3xl:block">
            <DiffPane :groups="[{ key: 'kit', label: t(`${key}.title`), rows: rows(data) }]" />
          </div>
          <ul class="flex flex-col gap-2 @3xl:hidden">
            <li
              v-for="(line, i) in data"
              :key="i"
              class="flex min-h-16 flex-col justify-center rounded-md border border-default px-3"
            >
              <span>{{ label(line) }}</span>
              <span class="text-sm text-muted">{{ t(`${key}.actions.${line.action}`) }}</span>
            </li>
          </ul>
        </div>
        <p
          v-else
          class="text-sm text-muted"
        >
          {{ t(data ? `${key}.unchanged` : `${key}.unavailable`) }}
        </p>
      </template>
    </HuvelaRegion>
  </UCard>
</template>
