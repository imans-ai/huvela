<script setup lang="ts">
/**
 * Person Record tab "Equipment and access": what the Person holds and held under each of their
 * relationships, read through the access module. Work Access joins this tab with the `work-access`
 * group.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import type { PersonRecord } from '../../people';
import { useCustodiesOf } from './queries';
import type { CustodyRow } from './types';

const props = defineProps<{ record: PersonRecord }>();
const { t } = useI18n();
const format = useTimeFormat();
const custodies = useCustodiesOf(() => props.record.person.id);

function stateLabel(row: CustodyRow): string {
  if (row.state === 'closed') return t('huvela.assets.equipment.custody.returned');
  return row.overdueDays ? t('huvela.assets.equipment.custody.overdue', { days: row.overdueDays }, row.overdueDays) : t('huvela.assets.equipment.custody.held');
}

function stateColor(row: CustodyRow): 'warning' | 'success' | 'neutral' {
  if (row.state === 'closed') return 'neutral';
  return row.overdueDays ? 'warning' : 'success';
}
</script>

<template>
  <section class="flex flex-col gap-2">
    <ImansSectionHeader :title="t('huvela.assets.equipment.tab.equipment')" />
    <HuvelaRegion
      :query="custodies"
      :empty="{ icon: 'i-lucide-laptop', title: t('huvela.assets.equipment.tab.empty_title'), description: t('huvela.assets.equipment.tab.empty_description') }"
    >
      <template #default="{ data: rows }">
        <ul
          role="list"
          class="flex flex-col divide-y divide-default"
        >
          <li
            v-for="row in rows"
            :key="row.id"
            class="flex min-h-16 flex-col gap-1 py-3"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="font-medium text-highlighted">{{ [row.assetTypeName, row.tag].filter(Boolean).join(' · ') }}</span>
              <UBadge
                :color="stateColor(row)"
                variant="subtle"
                :label="stateLabel(row)"
              />
            </div>
            <span
              v-if="row.deliveredAt"
              class="text-sm text-muted"
            >{{ t('huvela.assets.equipment.custody.delivered_on', { date: format.instant(row.deliveredAt) }) }}</span>
            <span
              v-if="row.term.state === 'pending'"
              class="text-sm text-warning"
            >{{ t('huvela.assets.equipment.custody.term_pending') }}</span>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
</template>
