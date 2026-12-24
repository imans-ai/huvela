<script setup lang="ts">
/**
 * One report's time (`/huvela/team/time/[relationshipId]`): when a day is chosen (`?date=`), that
 * day's bar and lists, where the manager acknowledges a finding or says "no absence"; then the
 * provisional statement of a calendar month (`?month=`), whose days open here. The Time Sheet and
 * its review arrive with the `closing` group.
 */
import { computed } from 'vue';
import { DayTimeline, StatementPanel, shiftMonth, useDay, useStatement } from '../../../../areas/worktime';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.team_time', to: '/huvela/team/time' }, { labelKey: 'huvela.worktime.breadcrumbs.report' }],
  permission: 'huvela.team.use',
});

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const KEY = 'huvela.worktime.results';
const relationshipId = computed(() => String(route.params.relationshipId));
const date = computed(() => (typeof route.query.date === 'string' ? route.query.date : null));
const month = computed(() => (typeof route.query.month === 'string' ? route.query.month : (date.value ?? new Date().toISOString()).slice(0, 7)));
const statement = useStatement('team', month, relationshipId);
const day = useDay('team', () => date.value ?? new Date().toISOString().slice(0, 10), relationshipId);
const empty = computed(() => ({ icon: 'i-lucide-calendar', title: t(`${KEY}.statement.empty_title`), description: t(`${KEY}.statement.empty_description`) }));
const monthLabel = computed(() => new Intl.DateTimeFormat(locale.value, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month.value}-15T12:00:00Z`)));
const dayLabel = computed(() => (date.value ? new Intl.DateTimeFormat(locale.value, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${date.value}T12:00:00Z`)) : ''));

const go = (by: number) => router.push({ query: { month: shiftMonth(month.value, by) } });
const dayLink = (value: string) => `/huvela/team/time/${relationshipId.value}?date=${value}&month=${month.value}`;
</script>

<template>
  <ImansPage
    id="huvela-team-time-relationshipId"
    width="medium"
    :title="t(`${KEY}.report.title`)"
  >
    <div class="flex flex-col gap-8">
      <section
        v-if="date"
        class="flex flex-col gap-3"
      >
        <ImansSectionHeader
          :title="dayLabel"
          :level="2"
        />
        <HuvelaRegion :query="day">
          <template #default="{ data }">
            <DayTimeline
              v-if="data"
              :day="data"
              acknowledge-as="team"
              @changed="day.refresh(); statement.refresh()"
            />
          </template>
        </HuvelaRegion>
      </section>
      <section class="flex flex-col gap-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <ImansSectionHeader
            :title="monthLabel"
            :level="2"
          />
          <div class="flex gap-2">
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-chevron-left"
              :aria-label="t(`${KEY}.statement.previous`)"
              @click="go(-1)"
            />
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-chevron-right"
              :aria-label="t(`${KEY}.statement.next`)"
              @click="go(1)"
            />
          </div>
        </div>
        <HuvelaRegion
          :query="statement"
          :empty="empty"
        >
          <template #default="{ data }">
            <StatementPanel
              v-if="data"
              :statement="data"
              :day-link="dayLink"
            />
          </template>
        </HuvelaRegion>
      </section>
    </div>
  </ImansPage>
</template>
