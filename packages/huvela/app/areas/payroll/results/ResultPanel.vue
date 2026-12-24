<script setup lang="ts">
/**
 * The result of a dispatched run, level 1: upload the statements the processor returned (one PDF
 * per person, named with the Registration Number), work the matching queue as a split view (the
 * files on the left, quarantined first; the chosen file and its proposal on the right, `?file=` in
 * the address), decide the variances (`missing`, `unexpected`), and accept. Arrow keys move through
 * the queue. Without control totals the comparison of sent and returned lines says "unavailable",
 * never zero. Earlier versions stay listed with their state.
 */
import { computed, ref, watch } from 'vue';
import { toBase64 } from '../../../kernel/documents';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { DiffPane } from '../../../kernel/visual';
import ReasonForm from '../runs/ReasonForm.vue';
import { useInputSet } from '../runs/queries';
import type { RunDetail } from '../runs/types';
import MatchPane from './MatchPane.vue';
import { acceptUrl, resultsUrl, useRunResults, varianceUrl } from './queries';
import { isOpen, nextInQueue, queueCounts, queueOrder } from './queue';
import type { ComparedValues, MatchRow, ResultVersion, VarianceResolution, VarianceRow } from './types';

const props = defineProps<{ run: RunDetail }>();
const emit = defineEmits<{ changed: [] }>();
const { t } = useI18n();
const dates = useTimeFormat();
const session = useImansSession();
const route = useRoute();
const results = useRunResults(() => props.run.id);
const people = useInputSet(() => props.run.id);
const canReceive = computed(() => session.can('huvela.payroll.exchange') && ['handed_off', 'result_received', 'result_accepted'].includes(props.run.state));
const canImport = computed(() => canReceive.value && session.can('huvela.import.prepare') && session.can('huvela.payroll_restricted.read'));
const canDecide = computed(() => session.can('huvela.payroll.prepare'));
const receive = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => resultsUrl(props.run.id));
const accept = useHuvelaCommand<Record<string, never>, unknown>('POST', () => acceptUrl(props.run.id));
const variance = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => varianceUrl(deciding.value?.id ?? ''));
const files = ref<File[] | null | undefined>([]);
const deciding = ref<VarianceRow | null>(null);
const resolution = ref<VarianceResolution>('accepted_from_processor');
const varianceOpen = ref(false);
const selected = ref<string | null>(typeof route.query.file === 'string' ? route.query.file : null);
const personItems = computed(() => (people.data?.people ?? []).map(person => ({ value: person.relationshipId, label: person.personName })));

const current = computed<ResultVersion | null>(() => results.data?.[0] ?? null);
const earlier = computed<readonly ResultVersion[]>(() => results.data?.slice(1) ?? []);
const queue = computed<MatchRow[]>(() => queueOrder(current.value?.matches ?? []));
const counts = computed(() => queueCounts(queue.value));
const chosen = computed<MatchRow | null>(() => queue.value.find(match => match.id === selected.value) ?? null);
const workable = computed(() => current.value?.state === 'received');
const varianceGroups = computed(() => (['missing', 'quantity_differs', 'amount_differs', 'unexpected'] as const)
  .map(kind => ({ kind, rows: current.value?.variances.filter(row => row.kind === kind) ?? [] })).filter(group => group.rows.length));

function comparisonOf(row: VarianceRow) {
  if (!row.comparison || (!row.comparison.sent && !row.comparison.returned)) return [];
  const quantity = (value: ComparedValues | null) => value?.quantity == null ? null : `${value.quantity} ${value.unit ?? ''}`.trim();
  const amount = (value: ComparedValues | null) => value?.amount == null ? null : `${value.amount} ${value.currency ?? ''}`.trim();
  const code = (value: ComparedValues | null) => value?.processorCode ?? value?.elementCode ?? null;
  return [{ key: row.id, label: t('huvela.payroll.result_sheet.line_comparison'), rows: [
    { label: t('huvela.payroll.result_sheet.processor_code'), before: code(row.comparison.sent), after: code(row.comparison.returned), changed: row.kind === 'missing' || row.kind === 'unexpected' },
    { label: t('huvela.payroll.result_sheet.quantity'), before: quantity(row.comparison.sent), after: quantity(row.comparison.returned), changed: row.kind === 'quantity_differs' },
    { label: t('huvela.payroll.result_sheet.amount'), before: amount(row.comparison.sent), after: amount(row.comparison.returned), changed: row.kind === 'amount_differs' },
  ] }];
}

watch(queue, (matches) => {
  if (matches.length > 0 && !matches.some(match => match.id === selected.value)) selected.value = nextInQueue(matches, null);
}, { immediate: true });

watch(selected, value => navigateTo({ query: { ...route.query, file: value ?? undefined } }, { replace: true }));

function move(step: 1 | -1) {
  const at = queue.value.findIndex(match => match.id === selected.value);
  const next = queue.value[Math.min(queue.value.length - 1, Math.max(0, at + step))];
  if (next) selected.value = next.id;
}

async function onUpload() {
  const chosenFiles = files.value ?? [];
  if (chosenFiles.length === 0) return;
  const encoded = await Promise.all(chosenFiles.map(async file => ({ name: file.name, content: toBase64(new Uint8Array(await file.arrayBuffer())) })));
  if (await receive.run({ runId: props.run.id, files: encoded })) {
    files.value = [];
    await results.refresh();
    emit('changed');
  }
}

async function onDecided() {
  const decided = selected.value;
  await results.refresh();
  selected.value = nextInQueue(queue.value, decided);
}

function startVariance(row: VarianceRow, value: VarianceResolution) {
  deciding.value = row;
  resolution.value = value;
  varianceOpen.value = true;
}

async function submitVariance(reason: string): Promise<string | null> {
  const row = deciding.value;
  if (!row) return null;
  if (!(await variance.run({ varianceId: row.id, resolution: resolution.value, reason }, { expectedVersion: row.version }))) return variance.message ?? '';
  await results.refresh();
  return null;
}

async function onAccept() {
  if (await accept.run({}, { expectedVersion: props.run.version })) {
    await results.refresh();
    emit('changed');
  }
}

const varianceName = (row: VarianceRow) => row.personName ?? (row.restricted ? t('huvela.payroll.results.restricted') : t('huvela.payroll.results.no_person'));
const matchName = (match: MatchRow) => match.personName ?? (match.restricted ? t('huvela.payroll.results.restricted') : t('huvela.payroll.results.no_person'));
const matchIcon = (match: MatchRow) => (match.state === 'confirmed' ? 'i-lucide-circle-check' : match.state === 'quarantined' ? 'i-lucide-shield-alert' : match.state === 'dismissed' ? 'i-lucide-circle-slash' : 'i-lucide-circle-dot');
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.payroll.results.title')"
      :description="t('huvela.payroll.results.description')"
    >
      <template #actions>
        <UButton
          v-if="canDecide && run.state === 'result_received'"
          icon="i-lucide-check-check"
          :disabled="(current?.blockers.length ?? 1) > 0"
          :loading="accept.pending"
          :label="t('huvela.payroll.results.accept')"
          @click="onAccept"
        />
      </template>
    </ImansSectionHeader>
    <ImansFormError :message="accept.message ?? ''" />
    <UAlert
      v-if="canImport"
      icon="i-lucide-file-up"
      variant="subtle"
      :title="t('huvela.payroll.result_sheet.title')"
      :description="t('huvela.payroll.result_sheet.import_help')"
    >
      <template #actions>
        <UButton
          to="/huvela/people/imports"
          variant="outline"
          :label="t('huvela.payroll.result_sheet.open_imports')"
        />
      </template>
    </UAlert>
    <UCard v-if="canReceive">
      <div class="flex flex-col gap-3">
        <span class="font-medium">{{ t('huvela.payroll.results.upload_title') }}</span>
        <span class="text-sm text-muted">{{ t('huvela.payroll.results.upload_help') }}</span>
        <UFileUpload
          v-model="files"
          class="w-full"
          accept=".pdf,application/pdf"
          layout="list"
          multiple
          :label="t('huvela.payroll.results.upload_label')"
        />
        <div>
          <UButton
            icon="i-lucide-upload"
            :disabled="(files ?? []).length === 0"
            :loading="receive.pending"
            :label="t('huvela.payroll.results.upload')"
            @click="onUpload"
          />
        </div>
        <ImansFormError :message="receive.message ?? ''" />
      </div>
    </UCard>
    <HuvelaRegion
      :query="results"
      :empty="{ icon: 'i-lucide-file-input', title: t('huvela.payroll.results.empty_title'), description: t('huvela.payroll.results.empty_description') }"
    >
      <template #default>
        <div
          v-if="current"
          class="flex flex-col gap-6"
        >
          <div class="flex flex-col gap-1">
            <div class="flex flex-wrap items-center gap-2">
              <h3 class="font-medium text-highlighted">
                {{ t('huvela.payroll.results.version', { number: current.number }) }}
              </h3>
              <UBadge
                variant="subtle"
                :color="current.state === 'accepted' ? 'success' : 'info'"
                :label="t(`huvela.payroll.results.states.${current.state}`)"
              />
            </div>
            <p class="text-sm text-muted">
              {{ current.onBehalfOf ? t('huvela.payroll.results.received_from', { at: dates.instant(current.receivedAt), name: current.onBehalfOf }) : t('huvela.payroll.results.received', { at: dates.instant(current.receivedAt) }) }}
            </p>
            <p
              v-if="current.note"
              class="text-sm"
            >
              {{ current.note }}
            </p>
            <p class="text-sm text-muted">
              {{ current.amountComparison === 'unavailable' ? t('huvela.payroll.results.comparison_unavailable') : t('huvela.payroll.result_sheet.non_authoritative') }}
            </p>
          </div>
          <UAlert
            v-if="current.blockers.length > 0"
            color="warning"
            variant="subtle"
            icon="i-lucide-list-checks"
            :title="t('huvela.payroll.results.blockers_title')"
          >
            <template #description>
              <ul class="flex flex-col gap-1">
                <li
                  v-for="blocker in current.blockers"
                  :key="blocker"
                >
                  {{ t(`huvela.payroll.errors.${blocker}`) }}
                </li>
              </ul>
            </template>
          </UAlert>
          <div
            v-if="current.level === 1 || queue.length"
            class="flex flex-col gap-3"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="font-medium text-highlighted">
                {{ t('huvela.payroll.results.queue_title') }}
              </h3>
              <span class="flex items-center gap-1 text-sm text-muted">
                <UKbd value="↑" /><UKbd value="↓" /> {{ t('huvela.payroll.results.queue_keys') }}
              </span>
            </div>
            <p class="text-sm text-muted">
              {{ t('huvela.payroll.results.queue_counts', { quarantined: counts.quarantined, proposed: counts.proposed, confirmed: counts.confirmed, dismissed: counts.dismissed }) }}
            </p>
            <div class="grid grid-cols-1 gap-4 @3xl:grid-cols-3">
              <ul
                class="flex max-h-160 flex-col gap-1 overflow-y-auto"
                :aria-label="t('huvela.payroll.results.queue_title')"
                @keydown.down.prevent="move(1)"
                @keydown.up.prevent="move(-1)"
              >
                <li
                  v-for="match in queue"
                  :key="match.id"
                >
                  <button
                    type="button"
                    class="flex min-h-12 w-full flex-col items-start gap-1 rounded-md border px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-primary"
                    :class="match.id === selected ? 'border-primary bg-elevated' : 'border-default hover:bg-elevated'"
                    :aria-current="match.id === selected ? 'true' : undefined"
                    @click="selected = match.id"
                  >
                    <span class="flex items-center gap-2 text-sm font-medium text-highlighted">
                      <UIcon
                        :name="matchIcon(match)"
                        class="size-4 shrink-0"
                      />
                      {{ matchName(match) }}
                    </span>
                    <span class="text-sm text-muted">{{ t(`huvela.payroll.results.match_states.${match.state}`) }} · {{ match.fileName }}</span>
                  </button>
                </li>
              </ul>
              <div class="@3xl:col-span-2">
                <MatchPane
                  v-if="chosen"
                  :run="run"
                  :match="chosen"
                  :workable="workable && isOpen(chosen)"
                  :people="personItems"
                  @decided="onDecided"
                />
              </div>
            </div>
          </div>
          <div
            v-if="current.variances.length > 0"
            class="flex flex-col gap-2"
          >
            <h3 class="font-medium text-highlighted">
              {{ t('huvela.payroll.results.variances') }}
            </h3>
            <p class="text-sm text-muted">
              {{ t('huvela.payroll.results.variances_help') }}
            </p>
            <section
              v-for="group in varianceGroups"
              :key="group.kind"
              class="flex flex-col gap-2"
            >
              <h4 class="text-sm font-medium text-highlighted">
                {{ t(`huvela.payroll.results.variance_kinds.${group.kind}`) }}
              </h4>
              <ul class="flex flex-col gap-2">
                <li
                  v-for="row in group.rows"
                  :key="row.id"
                  class="flex min-h-12 flex-col gap-2 border-b border-default py-2"
                >
                  <div class="flex flex-col">
                    <span class="text-sm font-medium">{{ varianceName(row) }}</span>
                    <span class="text-sm text-muted">
                      {{ t(`huvela.payroll.results.variance_kinds.${row.kind}`) }}
                      <template v-if="row.resolution"> · {{ t(`huvela.payroll.results.resolutions.${row.resolution}`) }}</template>
                    </span>
                    <span
                      v-if="row.reason"
                      class="text-sm"
                    >{{ row.reason }}</span>
                  </div>
                  <span
                    v-if="row.comparison?.issue"
                    class="text-sm text-muted"
                  >{{ t(`huvela.payroll.result_sheet.${row.comparison.issue}`) }}</span>
                  <DiffPane
                    v-if="row.comparison?.sent || row.comparison?.returned"
                    :groups="comparisonOf(row)"
                    :collapsed-unchanged="false"
                    :before-label="t('huvela.payroll.result_sheet.sent')"
                    :after-label="t('huvela.payroll.result_sheet.returned')"
                  />
                  <div
                    v-if="!row.resolution && !row.restricted && workable && canDecide"
                    class="flex flex-wrap gap-2"
                  >
                    <UButton
                      v-if="!row.mustReplace"
                      color="neutral"
                      variant="outline"
                      :label="t('huvela.payroll.results.resolve_accept')"
                      @click="startVariance(row, 'accepted_from_processor')"
                    />
                    <UButton
                      color="neutral"
                      variant="ghost"
                      :label="t('huvela.payroll.results.resolve_send_back')"
                      @click="startVariance(row, 'sent_back')"
                    />
                  </div>
                </li>
              </ul>
            </section>
          </div>
          <div
            v-if="earlier.length > 0"
            class="flex flex-col gap-1"
          >
            <h3 class="font-medium text-highlighted">
              {{ t('huvela.payroll.results.earlier') }}
            </h3>
            <ul class="flex flex-col gap-1 text-sm">
              <li
                v-for="version in earlier"
                :key="version.id"
              >
                {{ t('huvela.payroll.results.version', { number: version.number }) }} · {{ t(`huvela.payroll.results.states.${version.state}`) }} · {{ dates.instant(version.receivedAt) }}
              </li>
            </ul>
          </div>
        </div>
      </template>
    </HuvelaRegion>
    <ReasonForm
      v-model:open="varianceOpen"
      :title="t(`huvela.payroll.results.variance_title.${resolution}`)"
      :intro="deciding ? t('huvela.payroll.results.variance_intro', { name: varianceName(deciding), kind: t(`huvela.payroll.results.variance_kinds.${deciding.kind}`) }) : ''"
      :label="t('huvela.payroll.fields.reason')"
      :submit-label="t('huvela.payroll.results.resolve')"
      :min-length="3"
      :submit="submitVariance"
    />
  </section>
</template>
