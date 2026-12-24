<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ lens: 'my-learning' | 'team-learning' | 'assignments' }>();
defineExpose({ refresh });
const { t, d } = useI18n();
const rows = useHuvelaQuery<{ id: string; title: string | null; state: string; targetKind?: string; dueOn: string | null; overdue: boolean; personName?: string }[]>(
  () => `/api/huvela/ui/learning/${props.lens}`, { isEmpty: data => data.length === 0 },
);
function refresh() {
  return rows.refresh();
}
</script>

<template>
  <HuvelaRegion
    :query="rows"
    :empty="{ icon: 'i-lucide-graduation-cap', title: t('huvela.learning.screen.empty') }"
  >
    <template #default="{ data }">
      <ul class="space-y-3">
        <li
          v-for="row in data"
          :key="row.id"
          class="min-h-16"
        >
          <UCard>
            <div class="space-y-2">
              <p
                v-if="row.personName"
                class="text-sm text-muted"
              >
                {{ row.personName }}
              </p>
              <UButton
                v-if="lens === 'my-learning' && row.targetKind === 'path' && row.title"
                variant="link"
                :to="`/huvela/me/learning/path/${row.id}`"
                :label="row.title"
              />
              <p
                v-else
                class="font-medium"
              >
                {{ row.title ?? t('huvela.learning.delivery.restricted') }}
              </p>
              <UBadge
                color="neutral"
                variant="subtle"
              >
                {{ t(`huvela.learning.delivery.states.${row.overdue ? 'overdue' : row.state}`) }}
              </UBadge>
              <p
                v-if="row.dueOn"
                class="text-sm text-muted"
              >
                <time :datetime="row.dueOn">{{ d(new Date(`${row.dueOn}T12:00:00`).getTime()) }}</time>
              </p>
            </div>
          </UCard>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
