<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import type { PersonRecord } from '../../people';

const props = defineProps<{ record: PersonRecord; asOf?: string | null }>();
const { t } = useI18n();
const rows = useHuvelaQuery<{ relationshipId: string; state: string; assignments: { groupId: string; activities: string; hazards: { code: string }[] }[] }[]>('/api/huvela/ui/safety/person', {
  query: () => ({ personId: props.record.person.id, date: props.asOf ?? undefined }),
  isEmpty: items => !items.length,
});
</script>

<template>
  <HuvelaRegion
    :query="rows"
    :empty="{ icon: 'i-lucide-hard-hat', title: t('huvela.safety.register.unknown'), description: t('huvela.safety.register.empty_description') }"
  >
    <template #default="{ data }">
      <ul
        class="flex flex-col gap-3"
        role="list"
      >
        <li
          v-for="row in data"
          :key="row.relationshipId"
        >
          <UBadge>{{ t(`huvela.safety.register.${row.state}`) }}</UBadge>
          <ul role="list">
            <li
              v-for="assignment in row.assignments"
              :key="assignment.groupId"
            >
              {{ assignment.activities }}
              <span class="text-muted">{{ assignment.hazards.map((hazard) => hazard.code).join(', ') }}</span>
            </li>
          </ul>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
