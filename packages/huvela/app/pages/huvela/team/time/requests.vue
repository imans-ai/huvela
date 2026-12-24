<script setup lang="ts">
/**
 * My team › Time › Requests (`/huvela/team/time/requests`): the manager's queue, phone first: their
 * current reports' Treatment Requests and Declared Time that wait on the line manager, each with
 * what was asked and why, approved here or in the Inbox (the same Approval Case). A rejection or a
 * return needs a written comment, which the worker sees. A manager's own requests go to their
 * manager and never appear here; requests the manager made about a report wait on a time
 * specialist.
 */
import { TreatmentList, useTeamTreatmentQueue } from '../../../../areas/worktime';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.team_time', to: '/huvela/team/time' }, { labelKey: 'huvela.worktime.breadcrumbs.requests' }],
  permission: 'huvela.team.use',
});

const { t } = useI18n();
const KEY = 'huvela.worktime.treatment.queue';
const queue = useTeamTreatmentQueue();
</script>

<template>
  <ImansPage
    id="huvela-team-time-requests"
    width="medium"
  >
    <HuvelaRegion
      :query="queue"
      :empty="{ icon: 'i-lucide-inbox', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }"
    >
      <template #default="{ data }">
        <TreatmentList
          :lists="data"
          lens="team"
          @changed="queue.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
