<script setup lang="ts">
/**
 * Overtime Authorisations through a lens, newest first: the dates, the most overtime a day, the
 * reason and the state (a label and an icon, never colour alone). A pending request can be
 * withdrawn by whoever may ask it. Large rows, one column on a phone.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { hoursOf } from '../arrangements';
import { useOvertime, useWithdrawOvertime } from './queries';
import type { OvertimeLens, OvertimeState, OvertimeView } from './types';

const props = defineProps<{ lens: OvertimeLens }>();

const { t, locale } = useI18n();
const KEY = 'huvela.worktime.rosters.overtime';
const toast = useToast();
const confirm = useImansConfirm();
const rows = useOvertime(props.lens);
const withdraw = useWithdrawOvertime();

defineExpose({ refresh: () => rows.refresh() });

const dayFormat = computed(() => new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short', timeZone: 'UTC' }));
const range = (row: OvertimeView) => (row.from === row.to ? dayFormat.value.format(new Date(`${row.from}T00:00:00Z`)) : `${dayFormat.value.format(new Date(`${row.from}T00:00:00Z`))} – ${dayFormat.value.format(new Date(`${row.to}T00:00:00Z`))}`);

const STATE: Readonly<Record<OvertimeState, { icon: string; color: 'warning' | 'success' | 'error' | 'neutral' }>> = {
  requested: { icon: 'i-lucide-hourglass', color: 'warning' },
  approved: { icon: 'i-lucide-circle-check', color: 'success' },
  rejected: { icon: 'i-lucide-circle-x', color: 'error' },
  withdrawn: { icon: 'i-lucide-undo-2', color: 'neutral' },
};

const empty = computed(() => ({ icon: 'i-lucide-clock-plus', title: t(`${KEY}.empty_title`), description: t(`${KEY}.empty_${props.lens}`) }));

async function onWithdraw(row: OvertimeView) {
  const ok = await confirm({
    title: t(`${KEY}.withdraw_title`),
    description: t(`${KEY}.withdraw_description`, { dates: range(row) }),
    confirmLabel: t(`${KEY}.withdraw`),
  });
  if (!ok) return;
  const done = await withdraw.run(row);
  if (!done) {
    toast.add({ title: withdraw.message ?? '', color: 'error', icon: 'i-lucide-circle-x' });
    return;
  }
  toast.add({ title: t(`${KEY}.withdrawn`), color: 'success', icon: 'i-lucide-check' });
  await rows.refresh();
}
</script>

<template>
  <HuvelaRegion
    :query="rows"
    :empty="empty"
  >
    <template #default="{ data }">
      <ul class="flex flex-col gap-2">
        <li
          v-for="row in data"
          :key="row.id"
          class="flex min-h-16 flex-col gap-2 rounded-md border border-default p-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
        >
          <div class="flex min-w-0 flex-col gap-1">
            <span
              v-if="row.name"
              class="font-medium text-highlighted"
            >{{ row.name }}</span>
            <span class="text-sm text-default">{{ t(`${KEY}.summary`, { dates: range(row), hours: hoursOf(row.maxSeconds) }) }}</span>
            <span class="text-sm text-muted">{{ row.reason }}</span>
          </div>
          <div class="flex items-center gap-2">
            <UBadge
              :color="STATE[row.state].color"
              variant="subtle"
              :icon="STATE[row.state].icon"
            >
              {{ t(`${KEY}.states.${row.state}`) }}
            </UBadge>
            <UButton
              v-if="row.state === 'requested' && lens !== 'time'"
              variant="outline"
              color="neutral"
              icon="i-lucide-undo-2"
              :loading="withdraw.pending"
              @click="onWithdraw(row)"
            >
              {{ t(`${KEY}.withdraw`) }}
            </UButton>
          </div>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
