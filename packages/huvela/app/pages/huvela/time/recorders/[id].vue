<script setup lang="ts">
/**
 * One Recorder (`/huvela/time/recorders/[id]`): its classification label (a management record is
 * never shown as a REP), who made it, and the agreement that backs a REP-A; the Acquisition of the
 * last fourteen days, day by day; and, for an external clock or program, its raw files with their
 * import (journalled, already there, waiting for an attribution, failed), the upload of a new file
 * and the download of each file as it was received. Marks no relationship matched go to the
 * Attribution Inbox, linked from here.
 *
 * Phone: one column; the day list in two columns; the files as cards (`HuvelaTable`).
 */
import { computed, ref } from 'vue';
import {
  AcquisitionStrip, FileImportForm, type ImportReceipt, RecorderBadge, type SourceFileView, useAcquisition, useAttributionInbox, useRecorder,
  useSourceFileDownload, useSourceFiles,
} from '../../../../areas/timeclock';
import { useTimeFormat } from '../../../../kernel/time';
import { HuvelaRegion, HuvelaTable, blankTableHeader } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.time_tracking', to: '/huvela/time' }, { labelKey: 'huvela.timeclock.breadcrumbs.recorders', to: '/huvela/time/recorders' }, { labelKey: 'huvela.timeclock.breadcrumbs.recorder' }],
  permission: 'huvela.timeclock.manage',
});

const { t } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const recorderId = computed(() => String(route.params.id));
const recorder = useRecorder(recorderId);
const files = useSourceFiles(recorderId);
const inbox = useAttributionInbox(recorderId);
const downloader = useSourceFileDownload();

/** The last fourteen days, today included, as the viewer's calendar shows them. */
function isoDaysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
const range = computed(() => ({ recorderId: recorderId.value, from: isoDaysAgo(13), to: isoDaysAgo(0) }));
const acquisition = useAcquisition(range);

const uploading = ref(false);
const received = ref<ImportReceipt | null>(null);
const external = computed(() => recorder.data !== undefined && recorder.data !== null && recorder.data.kind !== 'builtin');

async function onReceived(receipt: ImportReceipt) {
  received.value = receipt;
  await files.refresh();
  // The import is a job: read again shortly, when it has usually finished.
  setTimeout(() => {
    void files.refresh();
    void acquisition.refresh();
    void inbox.refresh();
  }, 3000);
}

const columns = computed(() => [
  { accessorKey: 'fileName', header: t('huvela.timeclock.files.list.file') },
  { accessorKey: 'from', header: t('huvela.timeclock.files.list.range') },
  { accessorKey: 'import', header: t('huvela.timeclock.files.list.import') },
  { id: 'actions', header: blankTableHeader },
]);

const STATE_COLOR = { queued: 'neutral', imported: 'success', failed: 'error' } as const;
const STATE_ICON = { queued: 'i-lucide-loader', imported: 'i-lucide-circle-check', failed: 'i-lucide-circle-x' } as const;

function importLine(file: SourceFileView): string {
  if (file.import.state === 'failed' && file.import.failure) return t(file.import.failure.i18nKey);
  if (file.import.state === 'queued') return t('huvela.timeclock.files.list.queued');
  return t('huvela.timeclock.files.list.counts', { journalled: file.import.journalled, skipped: file.import.skipped, unmatched: file.import.unmatched });
}

function layoutLabel(file: SourceFileView): string {
  const name = file.layout.labelKey ? t(file.layout.labelKey) : file.layout.code;
  return t('huvela.timeclock.files.list.layout', { layout: name, version: file.layout.version });
}

const waiting = computed(() => inbox.data?.waiting ?? 0);
const acquisitionOfRecorder = computed(() => acquisition.data?.recorders[0] ?? null);
</script>

<template>
  <ImansPage
    id="huvela-time-recorders-id"
    width="full"
  >
    <HuvelaRegion
      :query="recorder"
      :empty="{ icon: 'i-lucide-hard-drive', title: t('huvela.timeclock.files.recorder.not_found.title'), description: t('huvela.timeclock.files.recorder.not_found.description') }"
    >
      <template #default="{ data }">
        <div
          v-if="data"
          class="flex flex-col gap-8"
        >
          <div class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="data.name"
              :description="`${data.legalEntityName} · ${t(`huvela.timeclock.recorders.kinds.${data.kind}`)} · ${t(`huvela.timeclock.recorders.states.${data.state}`)}`"
            />
            <div class="flex flex-wrap items-center gap-2">
              <RecorderBadge :classification="data.classification" />
              <span
                v-if="data.externalIdentity"
                class="text-sm text-muted"
              >{{ [data.externalIdentity.maker, data.externalIdentity.model, data.externalIdentity.serial ? t('huvela.timeclock.files.recorder.serial', { serial: data.externalIdentity.serial }) : null].filter(Boolean).join(' · ') }}</span>
              <span
                v-if="data.backing"
                class="text-sm text-muted"
              >{{ t('huvela.timeclock.files.recorder.backing', { reference: data.backing.reference ?? '—' }) }}</span>
            </div>
          </div>

          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t('huvela.timeclock.files.acquisition.title')"
              :description="external ? t('huvela.timeclock.files.acquisition.description_external') : t('huvela.timeclock.files.acquisition.description_builtin')"
            />
            <HuvelaRegion
              :query="acquisition"
              :empty="{ icon: 'i-lucide-calendar', title: t('huvela.timeclock.files.acquisition.empty.title'), description: t('huvela.timeclock.files.acquisition.empty.description') }"
            >
              <template #default>
                <div
                  v-if="acquisitionOfRecorder"
                  class="flex flex-col gap-3"
                >
                  <AcquisitionStrip
                    :days="acquisitionOfRecorder.days"
                    :label="t('huvela.timeclock.files.acquisition.title')"
                  />
                  <p
                    v-for="gap in acquisitionOfRecorder.sequenceGaps"
                    :key="gap.after"
                    class="text-sm text-muted"
                  >
                    {{ t('huvela.timeclock.files.acquisition.sequence_gap', { after: gap.after, before: gap.before, missing: gap.missing }) }}
                  </p>
                  <p
                    v-if="acquisitionOfRecorder.coveredThrough"
                    class="text-sm text-muted"
                  >
                    {{ t('huvela.timeclock.files.acquisition.covered_through', { date: format.date(acquisitionOfRecorder.coveredThrough) }) }}
                  </p>
                </div>
              </template>
            </HuvelaRegion>
          </section>

          <section
            v-if="external"
            class="flex flex-col gap-3"
          >
            <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-end @3xl:justify-between">
              <ImansSectionHeader
                :title="t('huvela.timeclock.files.list.title')"
                :description="t('huvela.timeclock.files.list.description')"
              />
              <UButton
                :label="t('huvela.timeclock.files.upload.button')"
                icon="i-lucide-upload"
                @click="uploading = true"
              />
            </div>
            <UAlert
              v-if="received"
              :color="received.replayed ? 'neutral' : 'success'"
              variant="subtle"
              :icon="received.replayed ? 'i-lucide-copy-check' : 'i-lucide-file-check'"
              :title="received.replayed ? t('huvela.timeclock.files.upload.replayed', { name: received.sourceFile.fileName }) : t('huvela.timeclock.files.upload.received', { name: received.sourceFile.fileName })"
            />
            <UAlert
              v-if="waiting > 0"
              color="warning"
              variant="subtle"
              icon="i-lucide-user-search"
              :title="t('huvela.timeclock.files.inbox.waiting', waiting)"
              :actions="[{ label: t('huvela.timeclock.files.inbox.open'), to: '/huvela/time/recorders/attribution', color: 'neutral', variant: 'outline' }]"
            />
            <UAlert
              v-if="downloader.failure.value"
              color="error"
              variant="subtle"
              icon="i-lucide-circle-alert"
              :title="t(downloader.failure.value.i18nKey, { ...downloader.failure.value.params })"
            />
            <HuvelaRegion
              :query="files"
              :empty="{ icon: 'i-lucide-file-clock', title: t('huvela.timeclock.files.list.empty.title'), description: t('huvela.timeclock.files.list.empty.description') }"
            >
              <template #default="{ data: rows }">
                <HuvelaTable
                  :data="rows"
                  :caption="t('huvela.timeclock.files.list.title')"
                >
                  <template #table>
                    <UTable
                      :data="[...rows]"
                      :columns="columns"
                      :caption="t('huvela.timeclock.files.list.title')"
                    >
                      <template #fileName-cell="{ row }">
                        <span class="font-medium text-highlighted">{{ row.original.fileName }}</span>
                        <span class="block text-sm text-muted">{{ layoutLabel(row.original) }}</span>
                      </template>
                      <template #from-cell="{ row }">
                        <span>{{ format.date(row.original.from) }} – {{ format.date(row.original.to) }}</span>
                        <span
                          v-if="row.original.firstSequence !== null"
                          class="block text-sm text-muted"
                        >{{ t('huvela.timeclock.files.list.numbers', { first: row.original.firstSequence, last: row.original.lastSequence ?? row.original.firstSequence }) }}</span>
                      </template>
                      <template #import-cell="{ row }">
                        <UBadge
                          :label="t(`huvela.timeclock.files.states.${row.original.import.state}`)"
                          :color="STATE_COLOR[row.original.import.state]"
                          :icon="STATE_ICON[row.original.import.state]"
                          variant="subtle"
                        />
                        <span class="block text-sm text-muted">{{ importLine(row.original) }}</span>
                        <span
                          v-if="row.original.warnings.length > 0"
                          class="block text-sm text-muted"
                        >{{ t('huvela.timeclock.files.list.warnings', row.original.warnings.length) }}</span>
                      </template>
                      <template #actions-cell="{ row }">
                        <div class="flex justify-end">
                          <UButton
                            :label="t('huvela.timeclock.files.list.download')"
                            icon="i-lucide-download"
                            variant="outline"
                            color="neutral"
                            @click="downloader.download(row.original.id)"
                          />
                        </div>
                      </template>
                    </UTable>
                  </template>
                  <template #card="{ row }">
                    <div class="flex flex-col gap-2">
                      <span class="font-medium text-highlighted">{{ row.fileName }}</span>
                      <span class="text-sm text-muted">{{ layoutLabel(row) }}</span>
                      <span class="text-sm text-muted">{{ format.date(row.from) }} – {{ format.date(row.to) }}</span>
                      <UBadge
                        :label="t(`huvela.timeclock.files.states.${row.import.state}`)"
                        :color="STATE_COLOR[row.import.state]"
                        :icon="STATE_ICON[row.import.state]"
                        variant="subtle"
                        class="self-start"
                      />
                      <span class="text-sm text-muted">{{ importLine(row) }}</span>
                      <UButton
                        :label="t('huvela.timeclock.files.list.download')"
                        icon="i-lucide-download"
                        variant="outline"
                        color="neutral"
                        class="justify-center"
                        @click="downloader.download(row.id)"
                      />
                    </div>
                  </template>
                </HuvelaTable>
              </template>
            </HuvelaRegion>
            <FileImportForm
              v-model:open="uploading"
              :recorder-id="data.id"
              :recorder-name="data.name"
              @received="onReceived"
            />
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
