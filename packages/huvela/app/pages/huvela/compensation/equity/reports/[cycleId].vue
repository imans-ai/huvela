<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../../../kernel/screens';
/**
 * One report cycle (`/huvela/compensation/equity/reports/[cycleId]`).
 */
definePageMeta({
  layout: 'shell',
  section: 'compensation',
  breadcrumb: [{ labelKey: 'huvela.compensation.nav.overview', to: '/huvela/compensation' }, { labelKey: 'huvela.compensation.nav.equity_reports', to: '/huvela/compensation/equity/reports' }, { labelKey: 'huvela.compensation.breadcrumbs.report_cycle' }],
  permission: 'huvela.pay_equity.run',
});

const { t } = useI18n();
const route = useRoute();
interface ReportCycle {
  eligibility: { state: string; entityWatch: boolean };
  calendar: { questionnaireDueOn: string; publicationDueOn: string | null };
  questionnaire: { submittedOn: string | null } | null;
  report: { receivedOn: string } | null;
  publication: { publishedOn: string } | null;
}
const cycle = useHuvelaQuery<ReportCycle>(() => `/api/huvela/ui/compensation/equity/reports/${encodeURIComponent(String(route.params.cycleId))}`);
</script>

<template>
  <ImansPage
    id="huvela-compensation-equity-report"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-file-chart-column"
        :title="t('huvela.compensation.equity.reporting')"
        :description="t('huvela.compensation.equity.reportingIntro')"
      />
    </template>
    <HuvelaRegion :query="cycle">
      <template #default="{ data }">
        <div class="space-y-4">
          <UBadge
            color="neutral"
            :label="t(`huvela.compensation.equity.eligibility.${data.eligibility.state}`)"
          />
          <UAlert
            v-if="data.eligibility.entityWatch"
            :title="t('huvela.compensation.equity.entityWatch')"
            color="warning"
          />
          <dl class="grid gap-4 @3xl:grid-cols-2">
            <div>
              <dt>{{ t('huvela.compensation.equity.questionnaire') }}</dt>
              <dd>{{ data.questionnaire?.submittedOn ?? t('huvela.compensation.equity.pending') }}</dd>
              <dd>{{ t('huvela.compensation.equity.dueOn', { date: data.calendar.questionnaireDueOn }) }}</dd>
            </div>
            <div>
              <dt>{{ t('huvela.compensation.equity.receipt') }}</dt>
              <dd>{{ data.report?.receivedOn ?? t('huvela.compensation.equity.pending') }}</dd>
            </div>
            <div>
              <dt>{{ t('huvela.compensation.equity.publication') }}</dt>
              <dd>{{ data.publication?.publishedOn ?? t('huvela.compensation.equity.pending') }}</dd>
              <dd>{{ data.calendar.publicationDueOn ? t('huvela.compensation.equity.dueOn', { date: data.calendar.publicationDueOn }) : t('huvela.compensation.equity.publicationDateUnavailable') }}</dd>
            </div>
          </dl>
          <UAlert :title="t('huvela.compensation.equity.internalPreviewUnavailable')" />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
