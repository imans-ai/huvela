<script setup lang="ts">
import { ref } from 'vue';
import { OpenFinding } from '../../../../areas/insights';
import { useAccess } from '../../../../kernel/access';
import { ActionPlansList } from '../../../../kernel/action-plans';

definePageMeta({
  layout: 'shell',
  section: 'insights',
  breadcrumb: [{ labelKey: 'huvela.insights.nav.landing', to: '/huvela/insights' }, { labelKey: 'huvela.insights.nav.action_plans' }],
  permission: 'huvela.insights.view',
});

const { t } = useI18n();
const { mayUse } = useAccess();
const opening = ref(false);
</script>

<template>
  <ImansPage
    id="huvela-insights-action-plans"
    width="full"
  >
    <template #actions>
      <UButton
        v-if="mayUse('huvela.insights.plans_manage')"
        icon="i-lucide-plus"
        :label="t('huvela.insights.plans.open')"
        @click="opening = true"
      />
    </template>
    <ActionPlansList />
    <OpenFinding
      v-if="mayUse('huvela.insights.plans_manage')"
      v-model:open="opening"
    />
  </ImansPage>
</template>
