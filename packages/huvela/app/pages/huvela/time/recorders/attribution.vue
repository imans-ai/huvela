<script setup lang="ts">
/**
 * The Attribution Inbox (`/huvela/time/recorders/attribution`): imported marks no Recorder
 * Enrolment matched, one entry per Recorder and worker identifier, the most marks first, with their
 * dates and why they wait. Attributing an entry asks who the worker is and why; every mark of that
 * identifier waiting on that Recorder is attributed, and the Recorder's next files match it by
 * themselves. The journal never changes.
 *
 * Phone: the entries as cards (`HuvelaTable`); the slideover takes the full width.
 */
import { computed, ref } from 'vue';
import { AttributeForm, type AttributionInboxItem, type AttributionResult, useAttributionInbox } from '../../../../areas/timeclock';
import { useTimeFormat } from '../../../../kernel/time';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.time_tracking', to: '/huvela/time' }, { labelKey: 'huvela.timeclock.breadcrumbs.recorders', to: '/huvela/time/recorders' }, { labelKey: 'huvela.timeclock.breadcrumbs.attribution' }],
  permission: 'huvela.timeclock.manage',
});

const { t } = useI18n();
const format = useTimeFormat();
const inbox = useAttributionInbox();
const chosen = ref<AttributionInboxItem | null>(null);
const attributing = ref(false);
const done = ref<AttributionResult | null>(null);

const columns = computed(() => [
  { accessorKey: 'worker', header: t('huvela.timeclock.files.inbox.worker') },
  { accessorKey: 'recorder', header: t('huvela.timeclock.files.inbox.recorder') },
  { accessorKey: 'marks', header: t('huvela.timeclock.files.inbox.marks') },
  { id: 'actions', header: '' },
]);

function start(item: AttributionInboxItem) {
  chosen.value = item;
  attributing.value = true;
}

async function onAttributed(result: AttributionResult) {
  done.value = result;
  await inbox.refresh();
}

const identifier = (item: AttributionInboxItem) => t('huvela.timeclock.files.inbox.identifier', { scheme: t(`huvela.timeclock.files.schemes.${item.worker.scheme}`), value: item.worker.value });
const dates = (item: AttributionInboxItem) => (item.firstDate === item.lastDate ? format.date(item.firstDate) : `${format.date(item.firstDate)} – ${format.date(item.lastDate)}`);
</script>

<template>
  <ImansPage
    id="huvela-time-recorders-attribution"
    width="full"
  >
    <div class="flex flex-col gap-6">
      <ImansSectionHeader
        :title="t('huvela.timeclock.files.inbox.title')"
        :description="t('huvela.timeclock.files.inbox.description')"
      />
      <UAlert
        v-if="done"
        color="success"
        variant="subtle"
        icon="i-lucide-user-check"
        :title="t('huvela.timeclock.files.attribute.done', done.attributed)"
        :description="done.leftOut > 0 ? t('huvela.timeclock.files.attribute.left_out', done.leftOut) : undefined"
      />
      <HuvelaRegion
        :query="inbox"
        :empty="{ icon: 'i-lucide-user-check', title: t('huvela.timeclock.files.inbox.empty.title'), description: t('huvela.timeclock.files.inbox.empty.description') }"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data.items"
            :caption="t('huvela.timeclock.files.inbox.title')"
          >
            <template #table>
              <UTable
                :data="[...data.items]"
                :columns="columns"
                :caption="t('huvela.timeclock.files.inbox.title')"
              >
                <template #worker-cell="{ row }">
                  <span class="font-medium text-highlighted">{{ identifier(row.original) }}</span>
                  <span class="block text-sm text-muted">{{ t(`huvela.timeclock.files.inbox.reasons.${row.original.reason}`) }}</span>
                </template>
                <template #recorder-cell="{ row }">
                  <ULink :to="`/huvela/time/recorders/${row.original.recorder.id}`">
                    {{ row.original.recorder.name }}
                  </ULink>
                </template>
                <template #marks-cell="{ row }">
                  <span>{{ t('huvela.timeclock.files.acquisition.marks', row.original.marks) }}</span>
                  <span class="block text-sm text-muted">{{ dates(row.original) }}</span>
                </template>
                <template #actions-cell="{ row }">
                  <div class="flex justify-end">
                    <UButton
                      :label="t('huvela.timeclock.files.attribute.button')"
                      icon="i-lucide-user-plus"
                      variant="outline"
                      color="neutral"
                      @click="start(row.original)"
                    />
                  </div>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex flex-col gap-2">
                <span class="font-medium text-highlighted">{{ identifier(row) }}</span>
                <span class="text-sm text-muted">{{ row.recorder.name }} · {{ t(`huvela.timeclock.files.inbox.reasons.${row.reason}`) }}</span>
                <span class="text-sm text-muted">{{ t('huvela.timeclock.files.acquisition.marks', row.marks) }} · {{ dates(row) }}</span>
                <UButton
                  :label="t('huvela.timeclock.files.attribute.button')"
                  icon="i-lucide-user-plus"
                  variant="outline"
                  color="neutral"
                  class="justify-center"
                  @click="start(row)"
                />
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
      <AttributeForm
        v-model:open="attributing"
        :item="chosen"
        @attributed="onAttributed"
      />
    </div>
  </ImansPage>
</template>
