<script setup lang="ts">
/**
 * The budget meter of one pool: proposed against authorised on the shell's usage meter, whose lane
 * turns as the pool runs out (the shell decides the thresholds, never the page), with reserved
 * (approved, not landed), committed (landed) and what remains as text beside it. Colour never
 * carries the meaning alone: "over budget" is written out.
 */
import { computed } from 'vue';
import { formatMoney } from '../structures/model';
import { type Meter, meterNumbers } from './model';

const props = defineProps<{
  meter: Meter;
  currency: string;
  /** Already translated: the pool's name. */
  label: string;
}>();

const { t, locale } = useI18n();
const money = (amount: string) => formatMoney(amount, props.currency, locale.value);
const numbers = computed(() => meterNumbers(props.meter));
</script>

<template>
  <div class="flex flex-col gap-2">
    <ImansUsageMeter
      :label="label"
      :used="numbers.used"
      :limit="numbers.limit > 0 ? numbers.limit : undefined"
      :used-label="money(meter.proposed)"
      :limit-label="money(meter.authorised)"
      :unlimited-label="t('huvela.compensation.reviews.meter.no_budget')"
      icon="i-lucide-piggy-bank"
    >
      <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        <dt class="text-muted">
          {{ t('huvela.compensation.reviews.meter.reserved') }}
        </dt>
        <dd class="tabular-nums">
          {{ money(meter.reserved) }}
        </dd>
        <dt class="text-muted">
          {{ t('huvela.compensation.reviews.meter.committed') }}
        </dt>
        <dd class="tabular-nums">
          {{ money(meter.committed) }}
        </dd>
        <dt class="text-muted">
          {{ t('huvela.compensation.reviews.meter.remaining') }}
        </dt>
        <dd class="tabular-nums">
          {{ money(meter.remaining) }}
        </dd>
      </dl>
      <p
        v-if="meter.over"
        class="flex items-center gap-1 text-sm text-error"
      >
        <UIcon
          name="i-lucide-triangle-alert"
          class="size-4 shrink-0"
        />
        {{ t('huvela.compensation.reviews.meter.over') }}
      </p>
    </ImansUsageMeter>
  </div>
</template>
