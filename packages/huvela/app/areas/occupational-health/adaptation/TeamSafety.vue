<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

interface TeamMember {
  relationshipId: string;
  name: string | null;
  restrictions: { id: string; type: string; statement: { key: string; value: string | null }; from: string; until: string | null; reviewOverdue: boolean }[];
  accommodations: { id: string; type: string; state: string; dueOn: string }[];
}

const { t } = useI18n();
const key = 'huvela.occupational_health.adaptation';
const format = useTimeFormat();
const query = useHuvelaQuery<TeamMember[]>('/api/huvela/ui/occupational-health/team', { isEmpty: rows => !rows.length });
</script>

<template>
  <HuvelaRegion
    :query="query"
    :empty="{ icon: 'i-lucide-hard-hat', title: t(`${key}.empty_team`) }"
  >
    <template #default="{ data }">
      <section
        v-for="row in data"
        :key="row.relationshipId"
        class="flex flex-col gap-3"
      >
        <ImansSectionHeader :title="row.name ?? t(`${key}.team_member`)" />
        <p
          v-if="!row.restrictions.length && !row.accommodations.length"
          class="text-muted"
        >
          {{ t(`${key}.empty_member`) }}
        </p>
        <ul
          v-else
          class="divide-y divide-default"
        >
          <li
            v-for="restriction in row.restrictions"
            :key="restriction.id"
            class="flex min-h-16 flex-col justify-center py-2"
          >
            <span>{{ t(restriction.statement.key, { value: restriction.type === 'posture' ? t(`${key}.postures.${restriction.statement.value}`) : restriction.statement.value ?? '' }) }}</span>
            <span class="text-muted">{{ t(`${key}.from`, { date: format.date(restriction.from) }) }}</span>
            <span
              v-if="restriction.until"
              class="text-muted"
            >{{ t(`${key}.until`, { date: format.date(restriction.until) }) }}</span>
            <span v-if="restriction.reviewOverdue">{{ t(`${key}.review_overdue`) }}</span>
          </li>
          <li
            v-for="measure in row.accommodations"
            :key="measure.id"
            class="flex min-h-16 flex-col justify-center py-2"
          >
            <span>{{ t(`${key}.measure_types.${measure.type}`) }} · {{ t(`${key}.measure_states.${measure.state}`) }}</span>
            <span class="text-muted">{{ t(`${key}.due`, { date: format.date(measure.dueOn) }) }}</span>
          </li>
        </ul>
      </section>
    </template>
  </HuvelaRegion>
</template>
