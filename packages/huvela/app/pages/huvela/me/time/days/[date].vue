<script setup lang="ts">
/**
 * One of the worker's days (`/huvela/me/time/days/[date]`): the day's bar, then its marks, slices,
 * quantities and findings with what resolves each. A forgotten exit is never closed by itself.
 * Treatment Requests are on `/huvela/me/time/requests`, not on this page.
 * `?relationshipId=` picks one of two relationships.
 */
import { computed } from 'vue';
import { DayTimeline, useDay } from '../../../../../areas/worktime';
import { HuvelaRegion } from '../../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.timeclock.nav.my_time', to: '/huvela/me/time' }, { labelKey: 'huvela.worktime.breadcrumbs.day' }],
  permission: 'huvela.self.use',
});

const { locale } = useI18n();
const route = useRoute();
const date = computed(() => String(route.params.date));
const relationshipId = computed(() => (typeof route.query.relationshipId === 'string' ? route.query.relationshipId : null));
const day = useDay('me', date, relationshipId);
const title = computed(() => new Intl.DateTimeFormat(locale.value, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${date.value}T12:00:00Z`)));
</script>

<template>
  <ImansPage
    id="huvela-me-time-days-date"
    width="medium"
    :title="title"
  >
    <HuvelaRegion :query="day">
      <template #default="{ data }">
        <DayTimeline :day="data" />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
