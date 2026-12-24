<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.goals.nav.goals', to: '/huvela/goals' }, { labelKey: 'huvela.goals.plans.approval_label' }],
  permission: 'huvela.goals.use',
});

interface ReviewPlan {
  readonly snapshot: {
    readonly goals: readonly { readonly id: string; readonly definition: {
      readonly title: string;
      readonly description: string | null;
      readonly weight: string | null;
      readonly keyResults: readonly { readonly title: string; readonly targetValue: string | null }[];
    }; }[];
    readonly revision?: { readonly reason: string };
  };
}

const { t } = useI18n();
const route = useRoute();
const plan = useHuvelaQuery<ReviewPlan>(() => `/api/huvela/ui/goals/plans/${String(route.params.planId)}`);
</script>

<template>
  <ImansPage
    id="huvela-goals-plan-review"
    width="medium"
  >
    <HuvelaRegion :query="plan">
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <ImansSectionHeader :title="t('huvela.goals.plans.approval_label')" />
          <p v-if="data.snapshot.revision">
            {{ data.snapshot.revision.reason }}
          </p>
          <ul class="flex flex-col gap-3">
            <li
              v-for="item in data.snapshot.goals"
              :key="item.id"
              class="flex min-h-16 flex-col gap-2 rounded-md border border-default p-4"
            >
              <h3 class="font-medium">
                {{ item.definition.title }}
              </h3>
              <p v-if="item.definition.description">
                {{ item.definition.description }}
              </p>
              <p v-if="item.definition.weight">
                {{ t('huvela.goals.plans.fields.weight') }}: {{ Number(item.definition.weight) * 100 }}%
              </p>
              <ul class="flex flex-col gap-1">
                <li
                  v-for="(line, position) in item.definition.keyResults"
                  :key="position"
                >
                  {{ line.title }}<template v-if="line.targetValue">
                    — {{ line.targetValue }}
                  </template>
                </li>
              </ul>
            </li>
          </ul>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
