<script setup lang="ts">
/**
 * Time tracking › Payroll hand-offs (`/huvela/time/handoffs`): the immutable revisions per period,
 * which payroll accepts; the CSV for an external payroll (logged; never a statutory file, and
 * downloading it is not acceptance).
 */
import { ref } from 'vue';
import { useAcceptHandoff, useExportHandoff, useHandoffs } from '../../../areas/worktime';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.time_tracking', to: '/huvela/time' }, { labelKey: 'huvela.worktime.breadcrumbs.handoffs' }],
  permission: 'huvela.time.export',
});

const { t } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const KEY = 'huvela.worktime.handoff.page';
const handoffs = useHandoffs();
const current = ref('');
const accept = useAcceptHandoff(current);
const download = useExportHandoff(current);

async function onAccept(id: string) {
  current.value = id;
  const done = await accept.run({});
  toast.add(done
    ? { title: t(`${KEY}.accepted`), color: 'success', icon: 'i-lucide-check' }
    : { title: accept.message ?? t(`${KEY}.failed`), color: 'error', icon: 'i-lucide-circle-alert' });
  if (done) await handoffs.refresh();
}

async function onExport(id: string) {
  current.value = id;
  const file = await download.run({});
  if (!file) {
    toast.add({ title: download.message ?? t(`${KEY}.failed`), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  const url = URL.createObjectURL(new Blob([file.content], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}
</script>

<template>
  <ImansPage
    id="huvela-time-handoffs"
    width="full"
  >
    <HuvelaRegion
      :query="handoffs"
      :empty="{ icon: 'i-lucide-send', title: t(`${KEY}.empty.title`), description: t(`${KEY}.empty.description`) }"
    >
      <template #default="{ data }">
        <ul
          role="list"
          class="grid grid-cols-1 gap-3"
        >
          <li
            v-for="item in data"
            :key="item.id"
            class="flex flex-col gap-2 rounded-md border border-default p-4"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-heading text-base font-medium text-highlighted">{{ t(`${KEY}.revision`, { competence: item.competence, revision: item.revision }) }}</span>
              <UBadge
                :label="item.accepted ? t(`${KEY}.accepted_on`, { date: format.instant(item.accepted.at) }) : t(`${KEY}.awaiting`)"
                :color="item.accepted ? 'success' : 'warning'"
                variant="subtle"
              />
            </div>
            <span class="text-sm text-muted">{{ t(`${KEY}.sheets`, { count: item.sheetIds.length }, item.sheetIds.length) }}</span>
            <div class="flex flex-wrap gap-2">
              <UButton
                :label="t(`${KEY}.export`)"
                icon="i-lucide-download"
                color="neutral"
                variant="outline"
                @click="onExport(item.id)"
              />
              <UButton
                v-if="!item.accepted"
                :label="t(`${KEY}.accept`)"
                color="primary"
                @click="onAccept(item.id)"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
