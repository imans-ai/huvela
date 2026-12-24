<script setup lang="ts">
/**
 * An hour-bank position: what is posted (balance, lots with their expiry), the reservations for
 * time off in lieu, and the projection from the open sheet, each labelled and never added together
 * on screen except in "available".
 */
import { computed } from 'vue';
import { ChartFrame, LaneTimeline, useLaneTimelineCopy } from '../../../kernel/visual';
import { type BankView, hoursMinutes } from './types';

const props = defineProps<{ bank: BankView }>();

const { t } = useI18n();
const format = useImansFormat();
const KEY = 'huvela.worktime.bank.position';
const copy = useLaneTimelineCopy(() => t(`${KEY}.lots`));
const lots = computed(() => props.bank.posted.lots.filter(lot => lot.remainingSeconds > 0));
const rows = computed(() => {
  let remaining = lots.value.reduce((sum, lot) => sum + lot.remainingSeconds, 0);
  return lots.value.map((lot) => {
    remaining -= lot.remainingSeconds;
    return { expiry: format.date(lot.expiresOn), remaining };
  });
});
const range = computed(() => {
  const from = lots.value.map(lot => lot.earnedOn).sort()[0];
  const to = lots.value.at(-1)?.expiresOn;
  return from && to && from < to ? { from, to } : null;
});
const lanes = computed(() => lots.value.map(lot => ({
  id: lot.id,
  label: hoursMinutes(lot.remainingSeconds),
  segments: [{ id: lot.id, label: hoursMinutes(lot.remainingSeconds), from: lot.earnedOn, to: lot.expiresOn, tone: 'neutral' as const }],
})));
</script>

<template>
  <div class="flex flex-col gap-6">
    <dl class="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
      <div class="rounded-md border border-default p-4">
        <dt class="text-sm text-muted">
          {{ t(`${KEY}.balance`) }}
        </dt>
        <dd class="font-heading text-xl">
          {{ hoursMinutes(bank.posted.balanceSeconds) }}
        </dd>
      </div>
      <div class="rounded-md border border-dashed border-default p-4">
        <dt class="text-sm text-muted">
          {{ t(`${KEY}.projection`) }}
        </dt>
        <dd class="font-heading text-xl">
          {{ hoursMinutes(bank.projection.creditSeconds - bank.projection.debitSeconds) }}
        </dd>
      </div>
      <div class="rounded-md border border-default p-4">
        <dt class="text-sm text-muted">
          {{ t(`${KEY}.reserved`) }}
        </dt>
        <dd class="font-heading text-xl">
          {{ hoursMinutes(bank.reservations.reduce((sum, item) => sum + item.seconds, 0)) }}
        </dd>
      </div>
      <div class="rounded-md border border-default p-4">
        <dt class="text-sm text-muted">
          {{ t(`${KEY}.available`) }}
        </dt>
        <dd class="font-heading text-xl">
          {{ hoursMinutes(bank.availableSeconds) }}
        </dd>
      </div>
    </dl>
    <p
      v-if="bank.enrolment === null"
      class="text-sm text-muted"
    >
      {{ t(`${KEY}.not_enrolled`) }}
    </p>
    <section
      v-if="lots.length > 0"
      class="flex flex-col gap-3"
    >
      <ImansSectionHeader :title="t(`${KEY}.lots`)" />
      <div
        v-if="range"
        class="hidden @3xl:block"
      >
        <LaneTimeline
          :lanes="lanes"
          :range="range"
          scale="month"
          :copy="copy"
        />
      </div>
      <ul
        role="list"
        class="grid grid-cols-1 gap-2"
      >
        <li
          v-for="lot in lots"
          :key="lot.id"
          class="flex min-h-16 flex-wrap items-center justify-between gap-2 rounded-md border border-default p-4"
        >
          <span>{{ t(`${KEY}.lot_line`, { earned: format.date(lot.earnedOn), expires: format.date(lot.expiresOn) }) }}</span>
          <span class="font-heading">{{ hoursMinutes(lot.remainingSeconds) }}</span>
        </li>
      </ul>
      <ChartFrame
        v-if="rows.length > 1"
        :data="rows"
        index="expiry"
        :label="t(`${KEY}.burn_down`)"
        :categories="[{ key: 'remaining', label: t(`${KEY}.available`) }]"
        :projection="['remaining']"
        :info="{ measures: t(`${KEY}.burn_down`), period: t(`${KEY}.lots`), excludes: t(`${KEY}.burn_down_excludes`) }"
        :table="{ caption: t(`${KEY}.burn_down`), index: t(`${KEY}.expiry`) }"
        :format="hoursMinutes"
      />
    </section>
    <section
      v-if="bank.entries.length > 0"
      class="flex flex-col gap-3"
    >
      <ImansSectionHeader :title="t(`${KEY}.history`)" />
      <ul
        role="list"
        class="flex flex-col gap-2 text-sm"
      >
        <li
          v-for="entry in bank.entries"
          :key="entry.id"
          class="flex justify-between gap-3"
        >
          <span>{{ format.date(entry.postedOn) }} · {{ t(`huvela.worktime.bank.entry_kinds.${entry.kind}`) }}</span>
          <span>{{ entry.direction === 'out' ? '-' : '+' }}{{ hoursMinutes(entry.seconds) }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>
