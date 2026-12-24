<script setup lang="ts">
/**
 * One type's balance, phone first: what is available in plain sentences ("You have 22 working days
 * to take. Use 3 of them by 31 December."), what is reserved by pending requests and what is
 * already scheduled, an accruing estimate that cannot be booked yet, and a "details" disclosure
 * with each lot. A balance the pack does not compute says so; an unknown one never shows a zero.
 */
import { computed, ref } from 'vue';
import { typeName } from '../types';
import type { TypeBalanceView } from './types';
import { positive, quantityText } from './words';
import { useTimeFormat } from '../../../kernel/time';

const props = defineProps<{ balance: TypeBalanceView }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const open = ref(false);
const q = (quantity: string) => quantityText((key, named, plural) => t(key, named, plural), quantity, props.balance.unit);
const estimates = computed(() => props.balance.lots.filter(lot => lot.estimate && positive(lot.earned)));
const title = computed(() => (props.balance.name ? typeName(props.balance.name, locale.value, key => t(key)) : t('huvela.time_off_entitlements.balance.unnamed')));
const visibleLots = computed(() => props.balance.lots.filter(lot => lot.state !== 'closed' || positive(lot.balance)));
</script>

<template>
  <UCard>
    <template #header>
      <ImansSectionHeader :title="title" />
    </template>
    <p
      v-if="balance.status === 'unsupported'"
      class="text-sm text-muted"
    >
      {{ t('huvela.time_off_entitlements.balance.unsupported') }}
    </p>
    <p
      v-else-if="balance.status === 'unknown'"
      class="text-sm text-muted"
    >
      {{ t('huvela.time_off_entitlements.balance.unknown') }}
    </p>
    <div
      v-else
      class="flex flex-col gap-2"
    >
      <p class="font-heading text-2xl font-semibold text-highlighted">
        {{ q(balance.total.available) }}
      </p>
      <p class="text-sm text-default">
        {{ t('huvela.time_off_entitlements.balance.to_take', { quantity: q(balance.total.available) }) }}
      </p>
      <p
        v-if="balance.nextDeadline"
        class="text-sm text-default"
      >
        {{ t('huvela.time_off_entitlements.balance.use_by', { quantity: q(balance.nextDeadline.quantity), date: format.date(balance.nextDeadline.on) }) }}
      </p>
      <p
        v-if="positive(balance.total.reserved)"
        class="text-sm text-muted"
      >
        {{ t('huvela.time_off_entitlements.balance.reserved', { quantity: q(balance.total.reserved) }) }}
      </p>
      <p
        v-if="positive(balance.total.scheduled)"
        class="text-sm text-muted"
      >
        {{ t('huvela.time_off_entitlements.balance.scheduled', { quantity: q(balance.total.scheduled) }) }}
      </p>
      <p
        v-for="lot in estimates"
        :key="lot.id"
        class="text-sm text-muted"
      >
        {{ t('huvela.time_off_entitlements.balance.estimate', { quantity: q(lot.earned) }) }}
      </p>
      <UCollapsible
        v-if="visibleLots.length > 0"
        v-model:open="open"
      >
        <UButton
          :label="t('huvela.time_off_entitlements.balance.details')"
          color="neutral"
          variant="ghost"
          :trailing-icon="open ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
          class="self-start"
        />
        <template #content>
          <ul
            role="list"
            class="mt-2 flex flex-col gap-2"
          >
            <li
              v-for="lot in visibleLots"
              :key="lot.id"
              class="rounded-md border border-default p-3 text-sm"
            >
              <p class="font-medium text-highlighted">
                {{ t('huvela.time_off_entitlements.balance.lot_period', { from: format.date(lot.earnFrom), to: format.date(lot.earnTo) }) }}
              </p>
              <p class="text-muted">
                {{ t(`huvela.time_off_entitlements.lot_sources.${lot.source}`) }} · {{ t(`huvela.time_off_entitlements.lot_states.${lot.state}`) }}
              </p>
              <dl class="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
                <dt class="text-muted">
                  {{ t('huvela.time_off_entitlements.figures.earned') }}
                </dt>
                <dd>{{ q(lot.earned) }}</dd>
                <dt class="text-muted">
                  {{ t('huvela.time_off_entitlements.figures.taken') }}
                </dt>
                <dd>{{ q(lot.taken) }}</dd>
                <dt class="text-muted">
                  {{ t('huvela.time_off_entitlements.figures.scheduled') }}
                </dt>
                <dd>{{ q(lot.scheduled) }}</dd>
                <dt class="text-muted">
                  {{ t('huvela.time_off_entitlements.figures.reserved') }}
                </dt>
                <dd>{{ q(lot.reserved) }}</dd>
                <dt class="text-muted">
                  {{ t('huvela.time_off_entitlements.figures.available') }}
                </dt>
                <dd>{{ q(lot.available) }}</dd>
                <template v-if="lot.deadline">
                  <dt class="text-muted">
                    {{ t('huvela.time_off_entitlements.figures.deadline') }}
                  </dt>
                  <dd>{{ format.date(lot.deadline) }}</dd>
                </template>
              </dl>
              <p
                v-if="lot.stateReasonKey"
                class="mt-2 text-muted"
              >
                {{ t(lot.stateReasonKey) }}
              </p>
            </li>
          </ul>
        </template>
      </UCollapsible>
    </div>
  </UCard>
</template>
