<script setup lang="ts">
/**
 * One run (`/huvela/payroll/runs/[id]`): where it stands (the run's stage track), its period,
 * deadlines and processor, the actions its state allows (submit, cancel), and tabs for Inputs,
 * Findings, Package, Result and Statements. Each tab is a group's panel; the commands decide again
 * what may be done.
 */
import { computed, ref, watch } from 'vue';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import FindingsPanel from '../findings/FindingsPanel.vue';
import PackagePanel from '../handoff/PackagePanel.vue';
import InputsPanel from '../inputs/InputsPanel.vue';
import ResultPanel from '../results/ResultPanel.vue';
import StatementsPanel from '../statements/StatementsPanel.vue';
import ReasonForm from './ReasonForm.vue';
import RunStateBar from './RunStateBar.vue';
import { PAYROLL_API, useRunDetail } from './queries';

const props = defineProps<{ runId: string }>();
const { t } = useI18n();
const dates = useTimeFormat();
const session = useImansSession();
const route = useRoute();
const run = useRunDetail(() => props.runId);
const submit = useHuvelaCommand<Record<string, never>, unknown>('POST', () => `${PAYROLL_API}/runs/${props.runId}/submit`);
const cancel = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => `${PAYROLL_API}/runs/${props.runId}/cancel`);
const cancelOpen = ref(false);
const TABS = ['inputs', 'findings', 'package', 'result', 'statements'] as const;
const tab = ref<string>(typeof route.query.tab === 'string' && (TABS as readonly string[]).includes(route.query.tab) ? route.query.tab : 'inputs');
const tabItems = computed(() => TABS.map(value => ({ value, label: t(`huvela.payroll.runs.tabs.${value}`) })));

watch(tab, value => navigateTo({ query: { ...route.query, tab: value } }, { replace: true }));

async function onSubmit() {
  if (!run.data) return;
  if (await submit.run({}, { expectedVersion: run.data.version })) await run.refresh();
}

async function submitCancel(reason: string): Promise<string | null> {
  if (!run.data) return null;
  if (!(await cancel.run({ runId: props.runId, reason }, { expectedVersion: run.data.version }))) return cancel.message ?? '';
  await run.refresh();
  return null;
}
</script>

<template>
  <HuvelaRegion
    :query="run"
    :not-found="{ title: t('huvela.payroll.runs.not_found') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <header class="flex flex-col gap-3">
          <div class="flex flex-col gap-1">
            <h1 class="text-xl font-semibold text-highlighted">
              {{ data.legalEntityName }} · {{ data.periodKey }}
            </h1>
            <p class="text-sm text-muted">
              {{ data.runKindLabelKey ? t(data.runKindLabelKey) : data.runKind }} · {{ data.payScheduleName }} · {{ t('huvela.payroll.runs.revision', { revision: data.revision }) }}
              <template v-if="data.individualPersonName">
                · {{ data.individualPersonName }}
              </template>
            </p>
            <p class="text-sm text-muted">
              {{ t('huvela.payroll.runs.dates', { cutOff: dates.date(data.cutOff), payment: dates.date(data.paymentDate) }) }}
              <template v-if="data.paymentDeadline">
                · {{ t('huvela.payroll.runs.deadline', { date: dates.date(data.paymentDeadline) }) }}
              </template>
              <template v-else-if="data.paymentDeadlineStatus === 'unconfirmed'">
                · {{ t('huvela.payroll.runs.deadline_unconfirmed') }}
              </template>
            </p>
            <p class="text-sm text-muted">
              {{ data.engagement.processorName ? t('huvela.payroll.runs.processor', { name: data.engagement.processorName }) : t('huvela.payroll.runs.no_processor') }}
            </p>
          </div>
          <RunStateBar :run="data" />
          <UAlert
            v-if="data.changedSinceSubmission.length > 0"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            :title="t('huvela.payroll.runs.changed_title')"
            :description="t('huvela.payroll.runs.changed_description', { sources: data.changedSinceSubmission.join(', ') })"
          />
          <UAlert
            v-if="data.state === 'in_review'"
            color="info"
            variant="subtle"
            icon="i-lucide-hourglass"
            :title="t('huvela.payroll.runs.in_review_title')"
            :description="t('huvela.payroll.runs.in_review_description')"
          />
          <UAlert
            v-if="data.soleAuthority"
            color="neutral"
            variant="subtle"
            icon="i-lucide-user-check"
            :title="t('huvela.payroll.runs.sole_authority')"
          />
          <div
            v-if="session.can('huvela.payroll.prepare')"
            class="flex flex-wrap gap-2"
          >
            <UButton
              v-if="data.state === 'open'"
              icon="i-lucide-send"
              :loading="submit.pending"
              :label="t('huvela.payroll.runs.submit')"
              @click="onSubmit"
            />
            <UButton
              v-if="data.state === 'open' || data.state === 'in_review' || data.state === 'approved'"
              color="error"
              variant="ghost"
              :label="t('huvela.payroll.runs.cancel')"
              @click="cancelOpen = true"
            />
          </div>
          <p
            v-if="submit.message"
            class="text-sm text-error"
          >
            {{ submit.message }}
          </p>
        </header>
        <UTabs
          v-model="tab"
          :items="tabItems"
          :content="false"
          variant="link"
          class="w-full overflow-x-auto"
        />
        <InputsPanel
          v-if="tab === 'inputs'"
          :run="data"
          @changed="run.refresh()"
        />
        <FindingsPanel
          v-else-if="tab === 'findings'"
          :run="data"
          @changed="run.refresh()"
        />
        <PackagePanel
          v-else-if="tab === 'package'"
          :run="data"
          @changed="run.refresh()"
        />
        <ResultPanel
          v-else-if="tab === 'result'"
          :run="data"
          @changed="run.refresh()"
        />
        <StatementsPanel
          v-else
          :run="data"
          @changed="run.refresh()"
        />
        <ReasonForm
          v-model:open="cancelOpen"
          :title="t('huvela.payroll.runs.cancel_title')"
          :intro="t('huvela.payroll.runs.cancel_intro')"
          :label="t('huvela.payroll.fields.reason')"
          :submit-label="t('huvela.payroll.runs.cancel')"
          :min-length="3"
          :submit="submitCancel"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
