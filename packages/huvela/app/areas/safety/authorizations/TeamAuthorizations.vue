<script setup lang="ts">
import { computed } from 'vue';
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { defineBins, HeatGrid } from '../../../kernel/visual';
import ClearanceBadge from './ClearanceBadge.vue';

type Value = 'cleared' | 'not_cleared' | 'pending' | 'unknown';
type Report = { relationshipId: string; name: string; statuses: { id: string; activity: string; scope: { kind: string; ref: string }; value: Value }[] };
const { t } = useI18n();
const base = 'huvela.safety.authorization';
const query = useHuvelaQuery<Report[]>('/api/huvela/ui/safety/team-authorizations', { isEmpty: data => !data.some(report => report.statuses.length) });
const keyOf = (row: Report['statuses'][number]) => `${row.activity}:${row.scope.kind}:${row.scope.ref}`;
const reports = computed(() => (query.data ?? []).filter(row => row.statuses.length));
const rows = computed(() => reports.value.map(row => ({ key: row.relationshipId, label: row.name })));
const columns = computed(() => [...new Map(reports.value.flatMap(row => row.statuses.map(cell => [keyOf(cell), { key: keyOf(cell), label: cell.activity }] as const))).values()]);
const cells = computed(() => reports.value.flatMap(row => row.statuses.map(cell => ({ row: row.relationshipId, column: keyOf(cell), state: cell.value }))));
const bins = defineBins([1]);
</script>

<template>
  <section class="space-y-4">
    <h2 class="text-lg font-semibold">
      {{ t('huvela.safety.nav.authorizations') }}
    </h2>
    <p class="text-muted">
      {{ t(`${base}.warning`) }}
    </p>
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-key-round', title: t(`${base}.empty`) }"
    >
      <HeatGrid
        :rows="rows"
        :columns="columns"
        :cells="cells"
        :bins="bins"
        :caption="t('huvela.safety.nav.authorizations')"
      >
        <template #cell="{ cell }">
          <ClearanceBadge
            v-if="cell.state === 'cleared' || cell.state === 'not_cleared' || cell.state === 'pending' || cell.state === 'unknown'"
            :value="cell.state"
          />
        </template>
      </HeatGrid>
    </HuvelaRegion>
  </section>
</template>
