<script setup lang="ts">
/**
 * The Goal Cycles page body (`/huvela/goals/cycles`): every cycle with its phase today, its dates
 * and its scope, the open ones first; a Goals Steward creates one in the cycle form. A row opens
 * the cycle's page.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion, HuvelaTable } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import CycleForm from './CycleForm.vue';
import type { CycleView } from './model';
import { useGoalCycles } from './queries';

const { t } = useI18n();
const format = useTimeFormat();
const session = useImansSession();
const router = useRouter();
const canManage = computed(() => session.can('huvela.goals.manage'));
const cycles = useGoalCycles();
const formOpen = ref(false);

const scopeLabel = (cycle: CycleView) => (cycle.scope.kind === 'organization' ? t('huvela.goals.cycles.scopes.organization') : cycle.scope.label ?? t(`huvela.goals.cycles.scopes.${cycle.scope.kind}`));
const period = (cycle: CycleView) => t('huvela.goals.cycles.period', { from: format.date(cycle.startsOn), to: format.date(cycle.endsOn) });

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.goals.cycles.fields.name') },
  { id: 'period', header: t('huvela.goals.cycles.fields.period') },
  { id: 'phase', header: t('huvela.goals.cycles.fields.phase') },
  { id: 'scope', header: t('huvela.goals.cycles.fields.scope') },
  { id: 'parent', header: t('huvela.goals.cycles.fields.parent') },
]);

async function onSaved(cycle: CycleView): Promise<void> {
  await router.push(`/huvela/goals/cycles/${cycle.id}`);
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <ImansToolbar :hidden="cycles.status === 'empty'">
      <template #actions>
        <UButton
          v-if="canManage"
          :label="t('huvela.goals.cycles.new')"
          icon="i-lucide-plus"
          color="primary"
          @click="formOpen = true"
        />
      </template>
    </ImansToolbar>
    <HuvelaRegion
      :query="cycles"
      :empty="{
        icon: 'i-lucide-calendar-range',
        title: t('huvela.goals.cycles.empty.title'),
        description: t('huvela.goals.cycles.empty.description'),
        actionLabel: canManage ? t('huvela.goals.cycles.new') : undefined,
      }"
      @empty-action="formOpen = true"
    >
      <template #default="{ data }">
        <HuvelaTable
          :data="data"
          :caption="t('huvela.goals.nav.cycles')"
        >
          <template #table>
            <UTable
              :data="data"
              :columns="columns"
              :caption="t('huvela.goals.nav.cycles')"
            >
              <template #name-cell="{ row }">
                <NuxtLink
                  :to="`/huvela/goals/cycles/${row.original.id}`"
                  class="font-medium text-highlighted hover:underline"
                >
                  {{ row.original.name }}
                </NuxtLink>
              </template>
              <template #period-cell="{ row }">
                {{ period(row.original) }}
              </template>
              <template #phase-cell="{ row }">
                <UBadge
                  :label="t(`huvela.goals.cycles.phases.${row.original.phase}`)"
                  color="neutral"
                  variant="subtle"
                />
              </template>
              <template #scope-cell="{ row }">
                {{ scopeLabel(row.original) }}
              </template>
              <template #parent-cell="{ row }">
                <span class="text-muted">{{ row.original.parentName ?? '—' }}</span>
              </template>
            </UTable>
          </template>
          <template #card="{ row }">
            <NuxtLink
              :to="`/huvela/goals/cycles/${row.id}`"
              class="flex min-h-16 flex-col gap-1"
            >
              <span class="font-medium text-highlighted">{{ row.name }}</span>
              <span class="text-sm text-muted">{{ period(row) }} · {{ t(`huvela.goals.cycles.phases.${row.phase}`) }}</span>
              <span class="text-sm text-muted">{{ scopeLabel(row) }}</span>
            </NuxtLink>
          </template>
        </HuvelaTable>
      </template>
    </HuvelaRegion>
    <CycleForm
      v-model:open="formOpen"
      @saved="onSaved"
    />
  </div>
</template>
