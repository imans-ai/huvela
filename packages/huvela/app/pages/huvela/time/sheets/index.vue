<script setup lang="ts">
/**
 * Time tracking › Time sheets (`/huvela/time/sheets`): the sheets of a period in the specialist's
 * population, filtered by computed state, with bulk review and closing. Closing reports every sheet
 * whose gates did not pass and leaves it open.
 */
import { computed, ref } from 'vue';
import { SheetTable, type SheetSummary, useCloseSheets, useMarkReviewed, usePeriods, useTimeSheets } from '../../../../areas/worktime';
import { useAccess } from '../../../../kernel/access';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.time_tracking', to: '/huvela/time' }, { labelKey: 'huvela.worktime.breadcrumbs.sheets' }],
  permission: 'huvela.time.view',
});

const { t } = useI18n();
const format = useImansFormat();
const toast = useToast();
const route = useRoute();
const { mayUse } = useAccess();
const KEY = 'huvela.worktime.closing.sheets';
const periodId = ref<string | undefined>(typeof route.query.period === 'string' ? route.query.period : undefined);
const STATES = ['all', 'open', 'ready', 'blocked', 'reviewed', 'closed'] as const;
const state = ref<(typeof STATES)[number]>('all');
const periods = usePeriods();
const sheets = useTimeSheets('time', () => ({ timePeriodId: periodId.value, ...(state.value === 'all' ? {} : { state: state.value }) }));
const selected = ref<string[]>([]);
const close = useCloseSheets();
const review = useMarkReviewed('time');
const link = (sheet: SheetSummary) => `/huvela/time/sheets/${sheet.id}`;
const periodItems = computed(() => (periods.data ?? []).map(period => ({ value: period.id, label: `${format.date(period.startsOn)} – ${format.date(period.endsOn)}` })));
const stateItems = computed(() => STATES.map(value => ({ value, label: t(value === 'all' ? `${KEY}.all_states` : `huvela.worktime.closing.states.${value}`) })));

async function onClose() {
  const done = await close.run({ sheetIds: selected.value });
  if (!done) {
    toast.add({ title: close.message ?? t(`${KEY}.failed`), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t(`${KEY}.closed`, { closed: done.closed.length, refused: done.refused.length }), color: done.refused.length === 0 ? 'success' : 'warning', icon: 'i-lucide-lock' });
  selected.value = [];
  await sheets.refresh();
}

async function onReview() {
  const done = await review.run({ sheetIds: selected.value });
  if (done) await sheets.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-time-sheets"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #filters>
          <USelect
            v-model="periodId"
            :items="periodItems"
            :placeholder="t(`${KEY}.period`)"
            :aria-label="t(`${KEY}.period`)"
          />
          <USelect
            v-model="state"
            :items="stateItems"
            :aria-label="t(`${KEY}.state`)"
          />
        </template>
        <template #actions>
          <UButton
            v-if="mayUse('huvela.time.close')"
            :label="t(`${KEY}.mark_reviewed`)"
            color="neutral"
            variant="outline"
            :disabled="selected.length === 0"
            :loading="review.pending"
            @click="onReview"
          />
          <UButton
            v-if="mayUse('huvela.time.close')"
            :label="t(`${KEY}.close`)"
            icon="i-lucide-lock"
            color="primary"
            :disabled="selected.length === 0"
            :loading="close.pending"
            @click="onClose"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="sheets"
      :empty="{ icon: 'i-lucide-file-text', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }"
    >
      <template #default="{ data }">
        <SheetTable
          v-model:selected="selected"
          :sheets="data.sheets"
          :link="link"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
