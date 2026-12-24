<script setup lang="ts">
/**
 * Chooses a period of whole months and how it is cut (the month is the base period; quarters, years
 * or the whole period as one total). The months are typed or picked as `YYYY-MM`; a reversed pair
 * is put in order.
 */
import { computed } from 'vue';
import { monthOf, monthsPeriod } from './cells';
import { GRANULARITIES, type Granularity, type PeriodChoice } from './types';

const props = withDefaults(defineProps<{
  /** The last month that may be chosen (`YYYY-MM`), usually the viewer's current month. */
  maxMonth?: string | null;
  granularities?: readonly Granularity[];
}>(), { maxMonth: null, granularities: () => GRANULARITIES });

const choice = defineModel<PeriodChoice>({ required: true });

const { t } = useI18n();

const fromMonth = computed({
  get: () => monthOf(choice.value.period.from),
  set: (value: string) => {
    if (value) choice.value = { ...choice.value, period: monthsPeriod(value, monthOf(choice.value.period.to)) };
  },
});

const toMonth = computed({
  get: () => monthOf(choice.value.period.to),
  set: (value: string) => {
    if (value) choice.value = { ...choice.value, period: monthsPeriod(monthOf(choice.value.period.from), value) };
  },
});

const granularity = computed({
  get: () => choice.value.granularity,
  set: (value: Granularity) => {
    choice.value = { ...choice.value, granularity: value };
  },
});

const items = computed(() => props.granularities.map(value => ({ label: t(`huvela.analytics.granularities.${value}`), value })));
</script>

<template>
  <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-end">
    <UFormField :label="t('huvela.analytics.period.from')">
      <UInput
        v-model="fromMonth"
        type="month"
        :max="maxMonth ?? undefined"
      />
    </UFormField>
    <UFormField :label="t('huvela.analytics.period.to')">
      <UInput
        v-model="toMonth"
        type="month"
        :max="maxMonth ?? undefined"
      />
    </UFormField>
    <UFormField :label="t('huvela.analytics.period.granularity')">
      <USelect
        v-model="granularity"
        :items="items"
        class="w-full @3xl:w-40"
      />
    </UFormField>
  </div>
</template>
