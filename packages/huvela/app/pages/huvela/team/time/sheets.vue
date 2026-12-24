<script setup lang="ts">
/**
 * My team › Time › Sheets (`/huvela/team/time/sheets`): the open sheets of current reports, with
 * what blocks each; the manager marks them reviewed (never their own sheet, which goes to their
 * manager). The worker's acknowledgement is never a gate.
 */
import { ref } from 'vue';
import { SheetTable, type SheetSummary, useMarkReviewed, useTimeSheets } from '../../../../areas/worktime';
import { useAccess } from '../../../../kernel/access';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.team_time', to: '/huvela/team/time' }, { labelKey: 'huvela.worktime.breadcrumbs.sheets' }],
  permission: 'huvela.team.use',
});

const { t } = useI18n();
const toast = useToast();
const { mayUse } = useAccess();
const KEY = 'huvela.worktime.closing.team';
const sheets = useTimeSheets('team', {});
const selected = ref<string[]>([]);
const review = useMarkReviewed('team');
const link = (sheet: SheetSummary) => `/huvela/team/time/${sheet.relationshipId}`;

async function onReview() {
  const done = await review.run({ sheetIds: selected.value });
  if (!done) {
    toast.add({ title: review.message ?? t(`${KEY}.failed`), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t(`${KEY}.reviewed`, { count: done.reviewed.length }, done.reviewed.length), color: 'success', icon: 'i-lucide-check' });
  selected.value = [];
  await sheets.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-team-time-sheets"
    width="full"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            v-if="mayUse('huvela.time.review')"
            :label="t(`${KEY}.mark_reviewed`)"
            icon="i-lucide-check-check"
            color="primary"
            :disabled="selected.length === 0"
            :loading="review.pending"
            @click="onReview"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="sheets"
      :empty="{ icon: 'i-lucide-file-check', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }"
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
