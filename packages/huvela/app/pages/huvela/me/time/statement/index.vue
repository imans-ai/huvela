<script setup lang="ts">
/**
 * The worker's provisional Time Statement (`/huvela/me/time/statement`): any calendar month
 * (`?month=`), whatever the period cycle, with every mark, the expected and worked time, totals and
 * what needs attention, labelled provisional until closing. The statement issued at closing, to
 * acknowledge or contest, arrives with the `closing` group (`/huvela/me/time/statement/[sheetId]`).
 */
import { computed } from 'vue';
import { StatementPanel, shiftMonth, useStatement } from '../../../../../areas/worktime';
import { HuvelaRegion } from '../../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.timeclock.nav.my_time', to: '/huvela/me/time' }, { labelKey: 'huvela.worktime.breadcrumbs.statement' }],
  permission: 'huvela.self.use',
});

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const KEY = 'huvela.worktime.results';
const month = computed(() => (typeof route.query.month === 'string' ? route.query.month : new Date().toISOString().slice(0, 7)));
const statement = useStatement('me', month);
const empty = computed(() => ({ icon: 'i-lucide-calendar', title: t(`${KEY}.statement.empty_title`), description: t(`${KEY}.statement.empty_description`) }));
const monthLabel = computed(() => new Intl.DateTimeFormat(locale.value, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month.value}-15T12:00:00Z`)));
const go = (by: number) => router.push({ query: { month: shiftMonth(month.value, by) } });
const dayLink = (date: string) => `/huvela/me/time/days/${date}`;
</script>

<template>
  <ImansPage
    id="huvela-me-time-statement"
    width="medium"
    :title="t(`${KEY}.statement.title`)"
  >
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="font-medium text-highlighted">{{ monthLabel }}</span>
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
    </div>
  </ImansPage>
</template>
