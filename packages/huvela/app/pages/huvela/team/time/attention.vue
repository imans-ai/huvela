<script setup lang="ts">
/**
 * The days of the manager's current reports that need attention (`/huvela/team/time/attention`):
 * findings worst first. Warnings are acknowledged in one tap, and a day without marks can be marked
 * "no absence"; what else blocks closing is resolved by a treatment, an absence or a roster, never
 * by an acknowledgement. Each row opens the report's day.
 */
import { computed } from 'vue';
import { type AttentionRow, AttentionList, useTeamAttention } from '../../../../areas/worktime';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.team_time', to: '/huvela/team/time' }, { labelKey: 'huvela.worktime.breadcrumbs.attention' }],
  permission: 'huvela.team.use',
});

const { t } = useI18n();
const KEY = 'huvela.worktime.results';
const rows = useTeamAttention();
const empty = computed(() => ({ icon: 'i-lucide-check-check', title: t(`${KEY}.attention.empty_title`), description: t(`${KEY}.attention.empty_team`) }));
const linkTo = (row: AttentionRow) => `/huvela/team/time/${row.relationshipId}?date=${row.date}`;
</script>

<template>
  <ImansPage
    id="huvela-team-time-attention"
    width="medium"
    :title="t(`${KEY}.attention.team_title`)"
    :description="t(`${KEY}.attention.team_description`)"
  >
    <HuvelaRegion
      :query="rows"
      :empty="empty"
    >
      <template #default="{ data }">
        <AttentionList
          :rows="data"
          acknowledge-as="team"
          :link-to="linkTo"
          @changed="rows.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
