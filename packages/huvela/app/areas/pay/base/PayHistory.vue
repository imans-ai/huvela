<script setup lang="ts">
/**
 * Base pay of one Person's relationships, phone-first: per relationship the amount in force (or
 * what is scheduled), its unit and schedule, then every recorded value, newest first, with where
 * it came from. Used by the Person Record tab Pay and by "My pay". When the viewer's rule does not
 * cover the amount, the rows say it is held back instead of showing an empty value.
 */
import { computed } from 'vue';
import { useQuantityFormat } from '../../../kernel/quantities';
import { useTimeFormat } from '../../../kernel/time';
import { type BasePayEntry, DEFAULT_SCHEDULE_NAME, type PayRelationshipView } from './types';

const props = defineProps<{ relationships: readonly PayRelationshipView[]; hidden: readonly string[] }>();

const { t } = useI18n();
const money = useQuantityFormat();
const dates = useTimeFormat();
const amountHidden = computed(() => props.hidden.includes('baseAmount'));

function amountOf(entry: BasePayEntry): string {
  if (entry.payUnit === 'variable_only') return t('huvela.pay.base.units.variable_only');
  if (amountHidden.value || entry.amount === null || entry.currency === null) return t('huvela.pay.base.history.amount_hidden');
  return t(`huvela.pay.base.per_unit.${entry.payUnit}`, { amount: money.money({ amount: entry.amount, currency: entry.currency }) });
}

const scheduleOf = (entry: BasePayEntry) => (entry.payScheduleName === DEFAULT_SCHEDULE_NAME ? t('huvela.pay.base.schedules.default_name') : entry.payScheduleName);

function periodOf(entry: BasePayEntry): string {
  return entry.to
    ? t('huvela.pay.base.history.between', { from: dates.date(entry.from), to: dates.date(entry.to) })
    : t('huvela.pay.base.history.since', { from: dates.date(entry.from) });
}
</script>

<template>
  <div class="flex flex-col gap-6">
    <UCard
      v-for="relationship in props.relationships"
      :key="relationship.relationshipId"
    >
      <template #header>
        <ImansSectionHeader
          :title="relationship.legalEntityName"
        />
      </template>
      <div class="flex flex-col gap-4">
        <div
          v-if="relationship.current"
          class="flex flex-col gap-1"
        >
          <span class="text-sm text-muted">{{ t('huvela.pay.base.history.current') }}</span>
          <span class="text-2xl font-semibold text-highlighted">{{ amountOf(relationship.current) }}</span>
          <span
            v-if="relationship.current.unitDescription"
            class="text-sm text-muted"
          >{{ relationship.current.unitDescription }}</span>
          <span class="text-sm text-muted">{{ t('huvela.pay.base.history.schedule', { name: scheduleOf(relationship.current) }) }}</span>
        </div>
        <p
          v-else
          class="text-sm text-muted"
        >
          {{ t('huvela.pay.base.history.nothing_current') }}
        </p>
        <ul class="flex flex-col divide-y divide-default">
          <li
            v-for="entry in relationship.history"
            :key="entry.id"
            class="flex flex-col gap-1 py-3"
          >
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-medium text-highlighted">{{ amountOf(entry) }}</span>
              <UBadge
                v-if="entry.future"
                color="info"
                variant="subtle"
              >
                {{ t('huvela.pay.base.history.scheduled') }}
              </UBadge>
              <UBadge
                v-if="entry.kind === 'correction'"
                color="neutral"
                variant="subtle"
              >
                {{ t('huvela.pay.base.history.corrected') }}
              </UBadge>
            </div>
            <span class="text-sm text-muted">{{ periodOf(entry) }}</span>
            <span class="text-sm text-muted">{{ t(`huvela.pay.base.history.origin.${entry.origin}`) }}</span>
          </li>
        </ul>
      </div>
    </UCard>
  </div>
</template>
