<script setup lang="ts">
/**
 * An Approval Case (ADR 0007): what is asked, the route as a stage track (seats, quorum,
 * Substitutes, due dates, escalation, the stages a Country Pack requires), who is asked and what
 * they decided beneath the selected stage, the decision itself under the current stage when the
 * viewer is an approver or their Substitute today, and every decision as the list twin. Reached
 * from the Inbox, the request's page and the notices; to someone the case does not concern, it does
 * not exist. After a decision the page reads the case again.
 */
import { CaseView, useCaseTrail } from '../../../kernel/approvals';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.items.home', to: '/huvela' }, { labelKey: 'huvela.approvals.panel.crumb' }],
  permission: 'huvela.approvals.decide',
});

const { t } = useI18n();
const route = useRoute();
const trail = useCaseTrail(() => String(route.params.caseId));
</script>

<template>
  <ImansPage
    id="huvela-approval-case"
    width="semi"
  >
    <HuvelaRegion
      :query="trail"
      :not-found="{ icon: 'i-lucide-file-question', title: t('huvela.approvals.panel.not_found.title'), description: t('huvela.approvals.panel.not_found.description'), actionLabel: t('huvela.approvals.panel.not_found.back'), actionTo: '/huvela' }"
    >
      <template #default="{ data }">
        <CaseView
          :trail="data"
          @changed="trail.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
