<script setup lang="ts">
/**
 * A list of Work Access rows with their state, as large rows that work on a phone. A removal is
 * shown as requested, confirmed or failed, never as "removed" before a confirmation (ADR 0085).
 */
import type { WorkAccessRow } from './types';

defineProps<{ rows: readonly WorkAccessRow[] }>();
const { t } = useI18n();

const COLORS: Readonly<Record<WorkAccessRow['state'], 'neutral' | 'info' | 'success' | 'warning' | 'error'>> = {
  requested: 'info',
  approved: 'info',
  active: 'success',
  removal_requested: 'warning',
  removed: 'neutral',
  removal_failed: 'error',
  rejected: 'neutral',
  cancelled: 'neutral',
};
</script>

<template>
  <ul class="flex flex-col divide-y divide-default">
    <li
      v-for="row in rows"
      :key="row.id"
      class="flex min-h-16 flex-col gap-1 py-3"
    >
      <div class="flex items-center justify-between gap-2">
        <span class="font-medium text-highlighted">{{ row.resourceName }}</span>
        <UBadge
          :color="COLORS[row.state]"
          variant="subtle"
          :label="t(`huvela.assets.work_access.states.${row.state}`)"
        />
      </div>
      <span class="text-sm text-muted">{{ t('huvela.assets.work_access.list.level', { level: row.levelLabel }) }}</span>
      <span
        v-if="row.accountIdentifier"
        class="text-sm text-muted"
      >{{ t('huvela.assets.work_access.list.account', { account: row.accountIdentifier }) }}</span>
      <span
        v-if="row.state === 'removal_requested' && row.removeAt"
        class="text-sm text-muted"
      >{{ t('huvela.assets.work_access.list.remove_at', { at: new Date(row.removeAt).toLocaleString() }) }}</span>
      <span
        v-if="row.sharedAccount"
        class="text-sm text-muted"
      >{{ t('huvela.assets.work_access.list.shared_account') }}</span>
      <span
        v-if="row.failureNote"
        class="text-sm text-error"
      >{{ row.failureNote }}</span>
    </li>
  </ul>
</template>
