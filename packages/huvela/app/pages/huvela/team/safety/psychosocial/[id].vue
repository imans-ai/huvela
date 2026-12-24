<script setup lang="ts">
import { psychosocialCopy as key, useAssessmentSummary } from '../../../../../areas/safety';
import { HuvelaRegion } from '../../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'team',
  breadcrumb: [{ labelKey: 'huvela.safety.psychosocial.summaryPermission', to: '/huvela/team/safety/psychosocial' }, { labelKey: 'huvela.safety.psychosocial.summary' }],
  permission: 'huvela.safety.psychosocial_summary',
});

const { t, te } = useI18n();
const route = useRoute();
const summary = useAssessmentSummary(() => String(route.params.id));
</script>

<template>
  <ImansPage
    id="huvela-psychosocial-summary"
    width="medium"
  >
    <HuvelaRegion :query="summary">
      <template #default="{ data }">
        <div class="grid gap-4">
          <h2 class="text-lg font-semibold">
            {{ data.title }}
          </h2>
          <p class="whitespace-pre-wrap">
            {{ data.summary.text }}
          </p>
          <ul>
            <li
              v-for="finding in data.conclusions"
              :key="finding.factor"
            >
              {{ te(`${key}.factors.${finding.factor}`) ? t(`${key}.factors.${finding.factor}`) : finding.factor }} · {{ finding.level }}
            </li>
          </ul>
          <p v-if="data.summary.actionIds.length">
            {{ t(`${key}.releasedActions`, { count: data.summary.actionIds.length }) }}
          </p>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
