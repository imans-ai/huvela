<script setup lang="ts">
/**
 * The manager's planning (`/huvela/team/time/planning`): the
 * rosters of the Crews their current reports are in, on the week grid, and the Overtime
 * Authorisations of the reports, asked ahead and decided in the Inbox.
 */
import { computed, ref } from 'vue';
import { OvertimeForm, OvertimeList, RosterPlanner, localDate, useOvertime, useTeamBoard } from '../../../../areas/worktime';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.team_time', to: '/huvela/team/time' }, { labelKey: 'huvela.worktime.breadcrumbs.planning' }],
  permission: 'huvela.rosters.plan',
});

const { t } = useI18n();
const KEY = 'huvela.worktime.rosters';
const today = localDate();
const tab = ref<string>('rosters');
const asking = ref(false);
const board = useTeamBoard();
const overtime = useOvertime('team');
const reports = computed(() => (board.data?.rows ?? []).map(row => ({ relationshipId: row.relationshipId, name: row.name ?? '—' })));
const tabs = computed(() => [
  { label: t(`${KEY}.planning.rosters`), value: 'rosters', icon: 'i-lucide-calendar-range' },
  { label: t(`${KEY}.planning.overtime`), value: 'overtime', icon: 'i-lucide-clock-plus' },
]);
</script>

<template>
  <ImansPage
    id="huvela-team-time-planning"
    width="full"
  >
    <div class="flex flex-col gap-6">
      <UTabs
        v-model="tab"
        :items="tabs"
        :content="false"
      />
      <RosterPlanner
        v-if="tab === 'rosters'"
        :today="today"
      />
      <section
        v-else
        class="flex flex-col gap-4"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-sm text-muted">
            {{ t(`${KEY}.overtime.team_description`) }}
          </p>
          <UButton
            icon="i-lucide-clock-plus"
            :disabled="reports.length === 0"
            @click="asking = true"
          >
            {{ t(`${KEY}.overtime.ask`) }}
          </UButton>
        </div>
        <OvertimeList lens="team" />
        <OvertimeForm
          v-model:open="asking"
          :people="reports"
          :today="today"
          @saved="overtime.refresh()"
        />
      </section>
    </div>
  </ImansPage>
</template>
