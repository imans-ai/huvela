<script setup lang="ts">
/**
 * One Import Run (`/huvela/people/imports/[runId]`; ADR 0018) as a guided flow: a stepper (Upload,
 * Map, Validate, Preview, Commit) that follows the run's state, each step reachable once the state
 * allows it. The commands are the run's own: the mapping command saves the Map step, then
 * validation, the commit (all or nothing) and the revert, each confirmed where it writes. While a
 * background job works on the run the page reads it again every few seconds.
 *
 * Width `wide` rather than the wizard's `compact`: the Map step sets two columns side by side and
 * the Validate step is a grid of the sheet's columns.
 */
import {
  RUN_STEPS, RunMapping, RunPreview, type RunStep, RunValidation, type RunView, WORKING_STATES, failureText, jobStatusOf, runSteps, useImportRun,
  useImportSheets, useResultsDownload, useRunAction,
} from '../../../../kernel/import';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.import.nav.imports', to: '/huvela/people/imports' }, { labelKey: 'huvela.import.breadcrumbs.run', dynamic: true }],
  permission: 'huvela.import.prepare',
});

const { t } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const session = useImansSession();
const confirm = useImansConfirm();
const toast = useToast();
const id = computed(() => String(route.params.runId));
const run = useImportRun(id);
const sheets = useImportSheets();
const validate = useRunAction(id, 'validate');
const commit = useRunAction(id, 'commit');
const revert = useRunAction(id, 'revert');
const results = useResultsDownload(id);
const canCommit = computed(() => session.can('huvela.import.commit'));
const mappingDirty = ref(false);

const STEP_ICONS: Readonly<Record<RunStep, string>> = {
  upload: 'i-lucide-file-up',
  map: 'i-lucide-cable',
  validate: 'i-lucide-list-checks',
  preview: 'i-lucide-eye',
  commit: 'i-lucide-check-check',
};

const steps = computed(() => (run.data ? runSteps(run.data) : null));
const step = ref<RunStep>('map');
// The step follows the run's state: a new state shows its step; the user may look back meanwhile.
watch(() => (run.data ? `${run.data.id}:${run.data.state}:${run.data.counts.rows}` : null), () => {
  if (steps.value) step.value = steps.value.current;
}, { immediate: true });

const stepItems = computed(() => RUN_STEPS.map(key => ({
  value: key,
  title: t(`huvela.import.steps.${key}`),
  icon: STEP_ICONS[key],
  disabled: !(steps.value?.reachable[key] ?? false),
})));

function chooseStep(value: string | number | undefined) {
  const found = RUN_STEPS.find(key => key === value);
  if (found && steps.value?.reachable[found]) step.value = found;
}

let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  timer = setInterval(() => {
    if (run.data && WORKING_STATES.includes(run.data.state)) void run.refresh();
  }, 3000);
});
onBeforeUnmount(() => clearInterval(timer));

async function act(command: typeof validate, current: RunView, done: string) {
  const updated = await command.run({}, { expectedVersion: current.version });
  if (!updated) {
    toast.add({ title: command.message ?? '', color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: done, color: 'success', icon: 'i-lucide-check' });
  await run.refresh();
}

async function onCommit(current: RunView) {
  const confirmed = await confirm({
    title: t('huvela.import.run.commit_confirm.title'),
    description: t('huvela.import.run.commit_confirm.description', {
      created: t('huvela.import.run.commit_confirm.created', { count: current.counts.create }),
      changed: t('huvela.import.run.commit_confirm.changed', { count: current.counts.update }),
    }),
    confirmLabel: t('huvela.import.run.commit'),
  });
  if (confirmed) await act(commit, current, t('huvela.import.run.commit_requested'));
}

async function onRevert(current: RunView) {
  const confirmed = await confirm({
    title: t('huvela.import.run.revert_confirm.title'),
    description: t('huvela.import.run.revert_confirm.description', { count: current.createdRecords }),
    confirmLabel: t('huvela.import.run.revert'),
    destructive: true,
  });
  if (confirmed) await act(revert, current, t('huvela.import.run.reverted'));
}

function disposalText(current: RunView): string {
  if (current.disposal.disposedAt) return t('huvela.import.run.disposed', { date: format.instant(current.disposal.disposedAt) });
  if (current.disposal.overdue) return t('huvela.import.list.disposal_overdue');
  return t('huvela.import.run.disposal', { date: format.instant(current.disposal.due) });
}

const mappedSheets = (current: RunView) => [...new Set(current.files.map(file => file.sheet).filter((code): code is string => code !== null))].map(code => ({ code }));
const hasIssues = (current: RunView) => current.counts.errors > 0 || current.counts.warnings > 0;
const sizeText = (bytes: number) => t('huvela.import.upload.size', { size: Math.max(1, Math.round(bytes / 1024)) });

const notFound = computed(() => ({
  icon: 'i-lucide-file-up',
  title: t('huvela.import.run.not_found.title'),
  description: t('huvela.import.run.not_found.description'),
  actionLabel: t('huvela.import.run.back'),
  actionTo: '/huvela/people/imports',
}));
</script>

<template>
  <ImansPage
    id="huvela-people-imports-runId"
    width="wide"
    :title="run.data ? t('huvela.import.run.title', { date: format.instant(run.data.createdAt) }) : undefined"
  >
    <HuvelaRegion
      :query="run"
      :not-found="notFound"
    >
      <template #default="{ data }">
        <div class="@container flex flex-col gap-6">
          <div class="flex flex-wrap items-center justify-between gap-4">
            <div class="flex flex-wrap items-center gap-2">
              <ImansJobStatusBadge
                :status="jobStatusOf(data.state)"
                :label="t(`huvela.import.states.${data.state}`)"
                size="md"
              />
              <span class="text-sm text-muted">
                {{ t(`huvela.import.modes.${data.mode}`) }} · {{ t('huvela.import.list.cutover', { date: format.date(data.cutoverDate) }) }}
              </span>
            </div>
            <UButton
              v-if="!data.disposal.disposedAt && hasIssues(data)"
              :label="t('huvela.import.run.download_results')"
              icon="i-lucide-download"
              color="neutral"
              variant="outline"
              :loading="results.pending"
              @click="results.run(mappedSheets(data))"
            />
          </div>
          <UStepper
            :model-value="step"
            :items="stepItems"
            :linear="false"
            color="primary"
            class="w-full"
            @update:model-value="chooseStep"
          />
          <UAlert
            v-if="data.state === 'validating' || data.state === 'committing'"
            color="info"
            variant="subtle"
            icon="i-lucide-loader"
            role="status"
            :title="t(`huvela.import.run.working.${data.state}`)"
          />
          <UAlert
            v-if="data.failure"
            color="error"
            variant="subtle"
            icon="i-lucide-circle-alert"
            role="alert"
            :title="t(`huvela.import.run.failed.${data.failure.stage}`)"
            :description="failureText(data.failure, t)"
          />

          <section
            v-if="step === 'upload'"
            class="flex flex-col gap-4"
          >
            <ImansSectionHeader
              :title="t('huvela.import.upload.title')"
              :description="t('huvela.import.upload.intro')"
              :level="2"
            />
            <ul class="flex flex-col gap-2">
              <li
                v-for="(file, index) in data.files"
                :key="`${index}-${file.name}`"
                class="flex flex-wrap items-center gap-2 rounded-md border border-default p-3"
              >
                <UIcon
                  name="i-lucide-file-spreadsheet"
                  class="size-5 shrink-0 text-muted"
                  aria-hidden="true"
                />
                <span class="min-w-0 truncate font-medium text-highlighted">{{ file.name }}</span>
                <span class="text-sm text-muted">
                  {{ t('huvela.import.mapping.file_summary', { count: file.rowCount, encoding: file.encoding }) }} · {{ sizeText(file.sizeBytes) }}
                </span>
              </li>
            </ul>
            <p class="text-sm text-muted">
              {{ disposalText(data) }}
            </p>
          </section>

          <section
            v-else-if="step === 'map'"
            class="flex flex-col gap-4"
          >
            <ImansSectionHeader
              :title="t('huvela.import.mapping.title')"
              :description="t('huvela.import.mapping.intro')"
              :level="2"
            />
            <RunMapping
              :run="data"
              :sheets="sheets.data ?? []"
              @saved="run.refresh()"
              @dirty="(value) => (mappingDirty = value)"
            />
            <div
              v-if="data.can.map"
              class="flex flex-col items-end gap-2 border-t border-default pt-4"
            >
              <p
                v-if="mappingDirty || !data.can.validate"
                class="text-sm text-muted"
              >
                {{ mappingDirty ? t('huvela.import.mapping.save_first') : t('huvela.import.mapping.blocked_validate') }}
              </p>
              <UButton
                :label="t('huvela.import.run.validate')"
                icon="i-lucide-list-checks"
                trailing-icon="i-lucide-arrow-right"
                :disabled="mappingDirty || !data.can.validate"
                :loading="validate.pending"
                @click="act(validate, data, t('huvela.import.run.validation_requested'))"
              />
            </div>
          </section>

          <section
            v-else-if="step === 'validate'"
            class="flex flex-col gap-4"
          >
            <ImansSectionHeader
              :title="t('huvela.import.validation.title')"
              :description="t('huvela.import.validation.intro')"
              :level="2"
            />
            <template v-if="data.state !== 'validating'">
              <RunValidation
                v-if="hasIssues(data)"
                :run="data"
              />
              <UAlert
                v-else
                color="success"
                variant="subtle"
                icon="i-lucide-circle-check"
                :title="t('huvela.import.validation.clean', { count: data.counts.rows })"
              />
              <div class="flex flex-wrap justify-end gap-2 border-t border-default pt-4">
                <UButton
                  v-if="steps?.reachable.preview"
                  :label="t('huvela.import.validation.to_preview')"
                  trailing-icon="i-lucide-arrow-right"
                  :color="data.counts.errors > 0 ? 'neutral' : 'primary'"
                  :variant="data.counts.errors > 0 ? 'outline' : 'solid'"
                  @click="step = 'preview'"
                />
              </div>
            </template>
          </section>

          <section
            v-else-if="step === 'preview'"
            class="flex flex-col gap-4"
          >
            <ImansSectionHeader
              :title="t('huvela.import.preview.title')"
              :description="t('huvela.import.preview.intro')"
              :level="2"
            />
            <RunPreview :run="data" />
            <div
              v-if="steps?.reachable.commit"
              class="flex flex-wrap justify-end gap-2 border-t border-default pt-4"
            >
              <UButton
                :label="t('huvela.import.preview.to_commit')"
                trailing-icon="i-lucide-arrow-right"
                @click="step = 'commit'"
              />
            </div>
          </section>

          <section
            v-else
            class="flex flex-col gap-4"
          >
            <ImansSectionHeader
              :title="t('huvela.import.commit.title')"
              :description="t(`huvela.import.commit.intro.${data.state}`)"
              :level="2"
            />
            <div class="grid grid-cols-2 gap-4 @3xl:grid-cols-4">
              <ImansStatCard
                :label="t('huvela.import.counts.rows')"
                :value="data.counts.rows"
              />
              <ImansStatCard
                :label="t('huvela.import.counts.create')"
                :value="data.counts.create"
              />
              <ImansStatCard
                :label="t('huvela.import.counts.update')"
                :value="data.counts.update"
              />
              <ImansStatCard
                :label="t('huvela.import.counts.unchanged')"
                :value="data.counts.unchanged"
              />
            </div>
            <UAlert
              v-if="data.can.commit && !canCommit"
              color="neutral"
              variant="subtle"
              icon="i-lucide-lock"
              :title="t('huvela.import.run.commit_needs_permission')"
            />
            <UAlert
              v-if="data.state === 'committed'"
              color="success"
              variant="subtle"
              icon="i-lucide-circle-check"
              :title="t('huvela.import.commit.done', { count: data.createdRecords })"
            />
            <p class="text-sm text-muted">
              {{ disposalText(data) }}
            </p>
            <div class="flex flex-wrap justify-end gap-2 border-t border-default pt-4">
              <UButton
                :label="t('huvela.import.run.back')"
                icon="i-lucide-arrow-left"
                color="neutral"
                variant="ghost"
                to="/huvela/people/imports"
              />
              <UButton
                v-if="data.state === 'failed' && data.can.map"
                :label="t('huvela.import.commit.fix_mapping')"
                icon="i-lucide-cable"
                color="neutral"
                variant="outline"
                @click="step = 'map'"
              />
              <UButton
                v-if="data.can.revert && canCommit"
                :label="t('huvela.import.run.revert')"
                icon="i-lucide-undo-2"
                color="error"
                variant="outline"
                :loading="revert.pending"
                @click="onRevert(data)"
              />
              <UButton
                v-if="data.can.commit && canCommit"
                :label="t('huvela.import.run.commit')"
                icon="i-lucide-check"
                color="primary"
                :loading="commit.pending"
                @click="onCommit(data)"
              />
            </div>
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
