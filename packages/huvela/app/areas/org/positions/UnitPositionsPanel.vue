<script setup lang="ts">
/**
 * The Positions panel of the unit page (registered with `registerUnitPanel`): on the date the page
 * reads, the unit's Positions with their state, how much of each is filled and, for HR and
 * managers, the vacant ones (the server leaves vacancies out for anyone else). Says so when
 * position management is off. A row opens the Positions page on that Position.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { fillPercent, stateColor } from './model';
import { usePositions } from './queries';

const props = defineProps<{ unitId: string; on: string }>();

const { t, locale } = useI18n();
const positions = usePositions(() => ({ on: props.on, unitId: props.unitId }));
const numberFormat = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 4 }));
const formatFte = (fte: string) => numberFormat.value.format(Number(fte));
const link = (id: string) => ({ path: '/huvela/org/positions', query: { position: id, ...(props.on ? { on: props.on } : {}) } });
</script>

<template>
  <HuvelaRegion
    :query="positions"
    :empty="{ icon: 'i-lucide-layout-grid', title: t('huvela.org.positions.unit_panel.empty_title'), description: t('huvela.org.positions.unit_panel.empty_description') }"
  >
    <template #default="{ data }">
      <p
        v-if="!data.enabled"
        class="text-sm text-muted"
      >
        {{ t('huvela.org.positions.unit_panel.off') }}
      </p>
      <ul
        v-else
        class="flex flex-col"
      >
        <li
          v-for="item in data.positions"
          :key="item.id"
          class="border-b border-default py-2 last:border-b-0"
        >
          <NuxtLink
            :to="link(item.id)"
            class="flex min-h-12 flex-col gap-1 rounded-md focus-visible:outline-2 focus-visible:outline-primary"
          >
            <span class="flex items-center justify-between gap-2">
              <span class="truncate font-medium text-highlighted">{{ item.title }}</span>
              <UBadge
                :label="t(`huvela.org.positions.states.${item.state}`)"
                :color="stateColor(item.state)"
                variant="outline"
              />
            </span>
            <UProgress
              :model-value="fillPercent(item)"
              :aria-label="t('huvela.org.positions.capacity_use', { used: formatFte(item.used), capacity: formatFte(item.capacity) })"
            />
            <span class="text-xs text-muted">
              {{ t('huvela.org.positions.number_line', { number: item.number }) }} · {{ t('huvela.org.positions.capacity_use', { used: formatFte(item.used), capacity: formatFte(item.capacity) }) }} · {{ t(`huvela.org.positions.occupancy.${item.occupancy}`) }}
            </span>
          </NuxtLink>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
