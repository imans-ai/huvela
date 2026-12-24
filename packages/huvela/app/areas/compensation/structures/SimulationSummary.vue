<script setup lang="ts">
/**
 * The impact simulation of a draft or of a published version: the people the structure would apply
 * to, below the minimum, above the maximum, missing inputs and the cost to bring everyone below to
 * the minimum per month and per year, in total and per Legal Entity and Establishment. While pay is
 * not recorded only the people and the missing grades are counted, and the summary says so.
 */
import { computed } from 'vue';
import { useStructureChoices } from '../../../kernel/structure';
import { type SimulationSnapshot, formatMoney } from './model';

const props = defineProps<{ simulation: SimulationSnapshot }>();

const { t, locale } = useI18n();
const choices = useStructureChoices();
const entityName = (id: string) => choices.data?.legalEntities.find(item => item.id === id)?.name ?? id;
const establishmentName = (id: string | null) => (id === null
  ? t('huvela.compensation.structures.simulation.no_establishment')
  : choices.data?.establishments.find(item => item.id === id)?.name ?? id);
const money = (amount: string | null) => (amount === null ? null : formatMoney(amount, props.simulation.currency, locale.value));

const people = (count: number) => t('huvela.compensation.structures.simulation.people', { count }, count);
const lines = (figures: Pick<SimulationSnapshot, 'population' | 'belowMinimum' | 'aboveMaximum' | 'missingInputs' | 'costToMinimumMonthly' | 'costToMinimumAnnual'>) => [
  people(figures.population),
  figures.belowMinimum === null ? null : t('huvela.compensation.structures.simulation.below', { count: figures.belowMinimum }, figures.belowMinimum),
  figures.aboveMaximum === null ? null : t('huvela.compensation.structures.simulation.above', { count: figures.aboveMaximum }, figures.aboveMaximum),
  figures.missingInputs === 0 ? null : t('huvela.compensation.structures.simulation.missing', { count: figures.missingInputs }, figures.missingInputs),
  figures.costToMinimumMonthly === null
    ? null
    : t('huvela.compensation.structures.simulation.cost', { monthly: money(figures.costToMinimumMonthly) ?? '', annual: money(figures.costToMinimumAnnual) ?? '' }),
].filter((line): line is string => line !== null);

const total = computed(() => lines(props.simulation));
const groups = computed(() => props.simulation.groups.map(group => ({
  key: `${group.legalEntityId}:${group.establishmentId ?? ''}`,
  title: `${entityName(group.legalEntityId)} · ${establishmentName(group.establishmentId)}`,
  lines: lines(group),
})));
</script>

<template>
  <div class="flex flex-col gap-3">
    <p
      v-if="simulation.payStatus === 'unsupported'"
      class="text-sm text-muted"
    >
      {{ t('huvela.compensation.structures.simulation.unsupported') }}
    </p>
    <p class="text-sm text-default">
      {{ total.join(' · ') }}
    </p>
    <ul
      v-if="groups.length > 0"
      class="flex flex-col divide-y divide-default rounded-md border border-default"
    >
      <li
        v-for="group in groups"
        :key="group.key"
        class="flex flex-col gap-1 p-3"
      >
        <span class="font-medium text-highlighted">{{ group.title }}</span>
        <span class="text-sm text-muted">{{ group.lines.join(' · ') }}</span>
      </li>
    </ul>
  </div>
</template>
