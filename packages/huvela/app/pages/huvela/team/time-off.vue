<script setup lang="ts">
/**
 * My team › Team time off (`/huvela/team/time-off`): the requests of the viewer's reports that wait
 * for a decision (each opens the Approval Case to decide it), and who is away in the next four
 * weeks or in the range chosen, one lane per report with the requests that wait striped and a count
 * of who is away each day (a list grouped by day on a phone, and beneath the lanes as their twin).
 * The type of an absence shows only when its visibility allows; otherwise "away". No threshold or
 * percentage of coverage is drawn. A viewer who manages nobody sees why the page is empty.
 */
import { computed, ref } from 'vue';
import { type RequestSummary, RequestList, TeamTimeline, useTeamTimeOff } from '../../../areas/time-off';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.team', to: '/huvela/team' }, { labelKey: 'huvela.time_off.nav.team_time_off' }],
  permission: 'huvela.team.use',
});

const { t } = useI18n();
const from = ref('');
const to = ref('');
const range = computed(() => ({ ...(from.value ? { from: from.value } : {}), ...(to.value ? { to: to.value } : {}) }));
const team = useTeamTimeOff(range);

const names = computed(() => Object.fromEntries((team.data?.pending ?? []).map(item => [item.id, item.name])));
const caseLink = (request: RequestSummary) => {
  const found = team.data?.pending.find(item => item.id === request.id);
  return found?.caseId ? `/huvela/approvals/${found.caseId}` : `/huvela/me/time-off/${request.id}`;
};
</script>

<template>
  <ImansPage
    id="huvela-team-time-off"
    width="full"
  >
    <HuvelaRegion
      :query="team"
      :empty="{ icon: 'i-lucide-calendar-range', title: t('huvela.time_off_requests.team.empty.title'), description: t('huvela.time_off_requests.team.empty.description') }"
    >
      <template #default="{ data }">
        <HuvelaNothingForYou
          v-if="!data.hasReports"
          icon="i-lucide-calendar-range"
          :title="t('huvela.time_off_requests.team.nobody.title')"
          :description="t('huvela.time_off_requests.team.nobody.description')"
        />
        <div
          v-else
          class="flex flex-col gap-8"
        >
          <section class="flex flex-col gap-3">
            <ImansSectionHeader :title="t('huvela.time_off_requests.team.to_decide', data.pending.length)" />
            <p
              v-if="data.pending.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.time_off_requests.team.nothing_to_decide') }}
            </p>
            <RequestList
              v-else
              :requests="data.pending"
              :link="caseLink"
              :names="names"
            />
          </section>

          <section class="flex flex-col gap-3">
            <ImansSectionHeader :title="t('huvela.time_off_requests.team.away')" />
            <div class="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
              <UFormField
                name="from"
                :label="t('huvela.time_off_requests.team.from')"
              >
                <UInput
                  v-model="from"
                  class="w-full"
                  type="date"
                  :placeholder="data.from"
                />
              </UFormField>
              <UFormField
                name="to"
                :label="t('huvela.time_off_requests.team.to')"
              >
                <UInput
                  v-model="to"
                  class="w-full"
                  type="date"
                  :placeholder="data.to"
                />
              </UFormField>
            </div>
            <p
              v-if="data.away.length === 0 && data.pending.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.time_off_requests.team.nobody_away') }}
            </p>
            <TeamTimeline
              v-else
              :view="data"
            />
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
