<script setup lang="ts">
import type { PersonRecord } from '../../people';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import CertificationBadge from './CertificationBadge.vue';

const props = defineProps<{ record: PersonRecord; asOf?: string | null }>();
const { t } = useI18n();
const today = new Date().toISOString().slice(0, 10);
const date = computed(() => props.asOf ?? today);
const query = useHuvelaQuery<{ id: string; certificationCode: string; state: string; until: string | null }[]>('/api/huvela/ui/learning/holdings', {
  query: () => ({ personId: props.record.person.id, date: date.value }), isEmpty: rows => !rows.length,
});
const stateOf = (row: { state: string; until: string | null }) => row.state === 'active' && row.until && row.until < date.value ? 'expired' : row.state;
</script>

<template>
  <HuvelaRegion
    :query="query"
    :empty="{ icon: 'i-lucide-badge-check', title: t('huvela.learning.screen.empty') }"
  >
    <template #default="{ data }">
      <ul class="divide-y divide-default">
        <li
          v-for="row in data"
          :key="row.id"
          class="flex flex-wrap items-center gap-3 py-3"
        >
          {{ row.certificationCode }} <CertificationBadge
            :status="stateOf(row)"
            :until="row.until"
          />
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
