<script setup lang="ts">
/**
 * Time tracking › Recorders (`/huvela/time/recorders`): every Recorder with its classification
 * label (a management record is never shown as a REP), its chain head, a check of its own hash
 * chain, and the raw marks export (Huvela's own layout, labelled as not an AFD); adding an external
 * clock or program; each Recorder's page (its files and Acquisition) and the Attribution Inbox.
 * Devices, kiosks included, are enrolled under Settings › Devices.
 */
import { computed, reactive, ref } from 'vue';
import {
  type ChainCheck, RecorderBadge, RecorderForm, type RecorderView, useAttributionInbox, useChainCheck, useRawMarksExport, useRecorders,
} from '../../../../areas/timeclock';
import { HuvelaRegion, HuvelaTable } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'administration',
  breadcrumb: [{ labelKey: 'huvela.worktime.nav.time_tracking', to: '/huvela/time' }, { labelKey: 'huvela.timeclock.breadcrumbs.recorders' }],
  permission: 'huvela.timeclock.manage',
});

const { t } = useI18n();
const format = useImansFormat();
const recorders = useRecorders();
const check = useChainCheck();
const exporter = useRawMarksExport();
const checks = reactive<Record<string, ChainCheck | 'pending' | 'failed'>>({});

const today = new Date().toISOString().slice(0, 10);
const monthAgo = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
const range = reactive({ from: monthAgo, to: today });
const exporting = ref<string | null>(null);
const adding = ref(false);
const inbox = useAttributionInbox();
const waiting = computed(() => inbox.data?.waiting ?? 0);

const columns = computed(() => [
  { accessorKey: 'name', header: t('huvela.timeclock.recorders.fields.name') },
  { accessorKey: 'classification', header: t('huvela.timeclock.recorders.fields.classification') },
  { accessorKey: 'state', header: t('huvela.timeclock.recorders.fields.state') },
  { accessorKey: 'lastSequence', header: t('huvela.timeclock.recorders.fields.last_sequence') },
  { id: 'actions', header: '' },
]);

function checkLabel(recorder: RecorderView): string | null {
  const result = checks[recorder.id];
  if (result === undefined) return null;
  if (result === 'pending') return t('huvela.timeclock.recorders.chain.checking');
  if (result === 'failed') return t('huvela.timeclock.recorders.chain.failed');
  return result.valid
    ? t('huvela.timeclock.recorders.chain.valid', { count: result.checked })
    : t(`huvela.timeclock.recorders.chain.problems.${result.problem}`, { sequence: result.sequence });
}

async function verify(recorder: RecorderView): Promise<void> {
  checks[recorder.id] = 'pending';
  try {
    checks[recorder.id] = await check(recorder.id);
  }
  catch {
    checks[recorder.id] = 'failed';
  }
}

async function exportMarks(recorder: RecorderView): Promise<void> {
  exporting.value = recorder.id;
  await exporter.download({ recorderId: recorder.id, from: range.from, to: range.to });
  exporting.value = null;
}
</script>

<template>
  <ImansPage
    id="huvela-time-recorders"
    width="full"
  >
    <div class="flex flex-col gap-6">
      <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-end @3xl:justify-between">
        <ImansSectionHeader
          :title="t('huvela.timeclock.recorders.title')"
          :description="t('huvela.timeclock.recorders.description')"
        />
        <UButton
          :label="t('huvela.timeclock.recorders.form.button')"
          icon="i-lucide-plus"
          @click="adding = true"
        />
      </div>
      <UAlert
        v-if="waiting > 0"
        color="warning"
        variant="subtle"
        icon="i-lucide-user-search"
        :title="t('huvela.timeclock.files.inbox.waiting', waiting)"
        :actions="[{ label: t('huvela.timeclock.files.inbox.open'), to: '/huvela/time/recorders/attribution', color: 'neutral', variant: 'outline' }]"
      />
      <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-end">
        <UFormField
          :label="t('huvela.timeclock.recorders.export.from')"
          name="from"
        >
          <UInput
            v-model="range.from"
            type="date"
          />
        </UFormField>
        <UFormField
          :label="t('huvela.timeclock.recorders.export.to')"
          name="to"
        >
          <UInput
            v-model="range.to"
            type="date"
          />
        </UFormField>
        <p class="text-sm text-muted @3xl:flex-1">
          {{ t('huvela.timeclock.recorders.export.not_afd') }}
        </p>
      </div>
      <UAlert
        v-if="exporter.failure.value"
        color="error"
        variant="subtle"
        icon="i-lucide-circle-alert"
        :title="t(exporter.failure.value.i18nKey, { ...exporter.failure.value.params })"
      />
      <UAlert
        v-else-if="exporter.last.value && exporter.last.value.withheld > 0"
        color="warning"
        variant="subtle"
        icon="i-lucide-eye-off"
        :title="t('huvela.timeclock.recorders.export.withheld', exporter.last.value.withheld)"
      />
      <HuvelaRegion
        :query="recorders"
        :empty="{ icon: 'i-lucide-hard-drive', title: t('huvela.timeclock.recorders.empty.title'), description: t('huvela.timeclock.recorders.empty.description') }"
      >
        <template #default="{ data }">
          <HuvelaTable
            :data="data"
            :caption="t('huvela.timeclock.recorders.title')"
          >
            <template #table>
              <UTable
                :data="[...data]"
                :columns="columns"
                :caption="t('huvela.timeclock.recorders.title')"
              >
                <template #name-cell="{ row }">
                  <ULink
                    :to="`/huvela/time/recorders/${row.original.id}`"
                    class="font-medium text-highlighted"
                  >
                    {{ row.original.name }}
                  </ULink>
                  <span class="block text-sm text-muted">{{ row.original.legalEntityName }} · {{ t(`huvela.timeclock.recorders.kinds.${row.original.kind}`) }}</span>
                </template>
                <template #classification-cell="{ row }">
                  <RecorderBadge :classification="row.original.classification" />
                </template>
                <template #state-cell="{ row }">
                  {{ t(`huvela.timeclock.recorders.states.${row.original.state}`) }}
                </template>
                <template #lastSequence-cell="{ row }">
                  <span>{{ row.original.lastSequence }}</span>
                  <span
                    v-if="row.original.lastRecordedAt"
                    class="block text-sm text-muted"
                  >{{ format.date(row.original.lastRecordedAt) }}</span>
                  <span
                    v-if="checkLabel(row.original)"
                    class="block text-sm text-muted"
                  >{{ checkLabel(row.original) }}</span>
                </template>
                <template #actions-cell="{ row }">
                  <div class="flex justify-end gap-2">
                    <UButton
                      :label="t('huvela.timeclock.recorders.chain.verify')"
                      icon="i-lucide-link"
                      variant="outline"
                      color="neutral"
                      @click="verify(row.original)"
                    />
                    <UButton
                      :label="t('huvela.timeclock.recorders.export.button')"
                      icon="i-lucide-download"
                      variant="outline"
                      color="neutral"
                      :loading="exporting === row.original.id"
                      @click="exportMarks(row.original)"
                    />
                  </div>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex flex-col gap-2">
                <ULink
                  :to="`/huvela/time/recorders/${row.id}`"
                  class="font-medium text-highlighted"
                >
                  {{ row.name }}
                </ULink>
                <span class="text-sm text-muted">{{ row.legalEntityName }} · {{ t(`huvela.timeclock.recorders.states.${row.state}`) }}</span>
                <RecorderBadge :classification="row.classification" />
                <span class="text-sm text-muted">{{ t('huvela.timeclock.recorders.fields.last_sequence') }}: {{ row.lastSequence }}</span>
                <span
                  v-if="checkLabel(row)"
                  class="text-sm text-muted"
                >{{ checkLabel(row) }}</span>
                <div class="flex flex-col gap-2">
                  <UButton
                    :label="t('huvela.timeclock.recorders.chain.verify')"
                    icon="i-lucide-link"
                    variant="outline"
                    color="neutral"
                    class="justify-center"
                    @click="verify(row)"
                  />
                  <UButton
                    :label="t('huvela.timeclock.recorders.export.button')"
                    icon="i-lucide-download"
                    variant="outline"
                    color="neutral"
                    class="justify-center"
                    :loading="exporting === row.id"
                    @click="exportMarks(row)"
                  />
                </div>
              </div>
            </template>
          </HuvelaTable>
        </template>
      </HuvelaRegion>
      <RecorderForm
        v-model:open="adding"
        @saved="recorders.refresh()"
      />
    </div>
  </ImansPage>
</template>
