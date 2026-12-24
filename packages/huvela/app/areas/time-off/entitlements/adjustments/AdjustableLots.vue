<script setup lang="ts">
/**
 * One relationship's lots, for HR to adjust: each lot in a row with its period, balance and
 * available days as the server reads them, its state as a label, "Adjust", and "Restore" on a lot
 * past its expiry that still holds days returned after it ran out. Rows are at least `min-h-16` and
 * stack in one column below `@3xl`.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';
import { typeName } from '../../types';
import type { LotView } from '../types';
import { quantityText } from '../words';
import { useRelationshipBalance } from './queries';

const props = defineProps<{ relationshipId: string }>();
const emit = defineEmits<{ choose: [choice: { lot: LotView; typeLabel: string; mode: 'adjustment' | 'restoration' }] }>();

const { t, locale } = useI18n();
const format = useTimeFormat();
const KEY = 'huvela.time_off_changes.adjustments.lots';
const balance = useRelationshipBalance(() => props.relationshipId);

const q = (quantity: string, unit: LotView['unit']) => quantityText((text, named, plural) => t(text, named, plural), quantity, unit);
/** A lot past its expiry that still holds days: they were returned after it ran out, and wait for a restoration. */
const restorable = (lot: LotView) => lot.state === 'expired' && Number(lot.balance) > 0;
const rows = computed(() => (balance.data?.types ?? []).flatMap(type => type.lots.map(lot => ({
  lot,
  typeLabel: type.name ? typeName(type.name, locale.value, key => t(key)) : type.absenceTypeCode,
}))));
const empty = computed(() => ({ icon: 'i-lucide-layers', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }));

defineExpose({ refresh: () => balance.refresh() });
</script>

<template>
  <HuvelaRegion
    :query="balance"
    :empty="empty"
  >
    <ul class="flex flex-col divide-y divide-default rounded-md border border-default">
      <li
        v-for="row in rows"
        :key="row.lot.id"
        class="flex min-h-16 flex-col gap-2 p-4 @3xl:flex-row @3xl:items-center @3xl:justify-between"
      >
        <div class="flex flex-col gap-1">
          <span class="font-medium text-highlighted">{{ row.typeLabel }}</span>
          <span class="text-sm text-default">
            {{ t(`${KEY}.line`, { from: format.date(row.lot.earnFrom), to: format.date(row.lot.earnTo), balance: q(row.lot.balance, row.lot.unit), available: q(row.lot.available, row.lot.unit) }) }}
          </span>
          <UBadge
            class="self-start"
            :label="t(`huvela.time_off_changes.lot_states.${row.lot.state}`)"
            :color="row.lot.state === 'expired' ? 'warning' : 'neutral'"
            variant="subtle"
          />
        </div>
        <div class="flex flex-col gap-2 @3xl:flex-row">
          <UButton
            :label="t(`${KEY}.adjust`)"
            :aria-label="t(`${KEY}.adjust_named`, { type: row.typeLabel })"
            color="neutral"
            variant="outline"
            class="min-h-16 justify-center @3xl:min-h-0"
            @click="emit('choose', { lot: row.lot, typeLabel: row.typeLabel, mode: 'adjustment' })"
          />
          <UButton
            v-if="restorable(row.lot)"
            :label="t(`${KEY}.restore`)"
            :aria-label="t(`${KEY}.restore_named`, { type: row.typeLabel })"
            color="neutral"
            variant="outline"
            class="min-h-16 justify-center @3xl:min-h-0"
            @click="emit('choose', { lot: row.lot, typeLabel: row.typeLabel, mode: 'restoration' })"
          />
        </div>
      </li>
    </ul>
  </HuvelaRegion>
</template>
