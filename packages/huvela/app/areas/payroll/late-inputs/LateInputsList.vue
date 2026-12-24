<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { PAYROLL_API, useRunBoard } from '../runs/queries';

const { t } = useI18n();
const access = useImansSession();
const route = useRoute();
const runId = ref(typeof route.query.run === 'string' ? route.query.run : '');
const runs = useRunBoard({});
const activeRun = computed(() => runs.data?.find(row => row.id === runId.value));
const runItems = computed(() => (runs.data ?? []).filter(row => row.approvedAt).map(row => ({
  value: row.id, label: `${row.legalEntityName} · ${row.periodKey} · ${t(`huvela.payroll.run_kinds.${row.runKind}`)}`,
})));
const targets = computed(() => (runs.data ?? []).filter(row => row.state === 'open' && row.runKind === 'regular'
  && row.payScheduleId === activeRun.value?.payScheduleId && row.periodFrom > (activeRun.value?.periodTo ?? '')).map(row => ({ value: row.id, label: row.periodKey })));

const dispositions = ['no_effect', 'difference_on', 'supplementary_run', 'revised_package', 'new_result_requested'] as const;
type Disposition = (typeof dispositions)[number];
interface Item {
  key: string;
  relationshipId: string;
  personName: string | null;
  periodKey: string;
  runVersion: number;
  impactCount: number;
  disposition: Disposition | 'reopened' | null;
  targetRunId: string | null;
  reason?: string;
}
const url = `${PAYROLL_API}/late-inputs`;
const items = useHuvelaQuery<readonly Item[]>(url, { query: () => (runId.value ? { runId: runId.value } : {}), isEmpty: rows => rows.length === 0 });
const command = useHuvelaCommand<{ runId: string; relationshipId: string; key: string; disposition: Disposition; reason: string; targetRunId?: string }, { id: string }>('POST', url);
const selected = ref<Item | null>(null);
const open = ref(false);
const state = reactive<{ disposition?: Disposition; reason: string; targetRunId?: string }>({ reason: '' });
const schema = z.object({ disposition: z.enum(dispositions), reason: z.string().trim().min(1).max(500), targetRunId: z.string().optional() });
const choices = computed(() => dispositions.filter((value) => {
  if (value === 'no_effect') return access.can('huvela.payroll.prepare');
  if (!access.can('huvela.payroll.approve')) return false;
  if (value === 'revised_package') return access.can('huvela.payroll.reopen') && ['approved', 'handed_off'].includes(activeRun.value?.state ?? '');
  if (value === 'new_result_requested') return activeRun.value?.state === 'result_received';
  if (value === 'difference_on') return activeRun.value?.state !== 'approved' && targets.value.length > 0;
  return activeRun.value !== undefined && activeRun.value.state !== 'approved';
}).map(value => ({ value, label: t(`huvela.payroll.late.dispositions.${value}`) })));

function choose(row: Item) {
  selected.value = row;
  Object.assign(state, { disposition: choices.value[0]?.value, reason: '', targetRunId: undefined });
  open.value = true;
}

async function submit() {
  if (!selected.value || !state.disposition) return;
  const { relationshipId, key, runVersion } = selected.value;
  const saved = await command.run({ runId: runId.value, relationshipId, key, disposition: state.disposition, reason: state.reason,
    ...(state.disposition === 'difference_on' && state.targetRunId ? { targetRunId: state.targetRunId } : {}),
  }, { expectedVersion: runVersion });
  if (!saved) return;
  open.value = false;
  await Promise.all([items.refresh(), runs.refresh()]);
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.payroll.late.title')"
      :description="t('huvela.payroll.late.description')"
    />
    <UFormField :label="t('huvela.payroll.late.select_run')">
      <USelect
        v-model="runId"
        class="w-full @3xl:w-96"
        :items="runItems"
        :loading="runs.status === 'loading'"
        :placeholder="t('huvela.payroll.late.select_run')"
      />
    </UFormField>
    <HuvelaRegion
      v-if="runId"
      :query="items"
      :empty="{ icon: 'i-lucide-history', title: t('huvela.payroll.late.empty'), description: t('huvela.payroll.late.description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-2">
          <li
            v-for="row in data"
            :key="`${row.relationshipId}:${row.key}`"
            class="flex flex-wrap items-center justify-between gap-3 rounded-md border border-default p-4"
          >
            <div class="flex flex-col gap-1">
              <NuxtLink
                class="font-medium text-primary"
                :to="`/huvela/payroll/runs/${runId}/people/${row.relationshipId}`"
              >
                {{ row.personName || t('huvela.payroll.late.person') }} · {{ row.periodKey }}
              </NuxtLink>
              <p class="text-sm text-muted">
                {{ row.disposition ? t(`huvela.payroll.late.dispositions.${row.disposition}`) : t('huvela.payroll.late.pending') }}
              </p>
              <p
                v-if="row.reason"
                class="text-sm"
              >
                {{ row.reason }}
              </p>
            </div>
            <UButton
              v-if="row.targetRunId"
              color="neutral"
              variant="outline"
              :to="`/huvela/payroll/runs/${row.targetRunId}`"
              :label="t('huvela.payroll.late.target_run')"
            />
            <UButton
              v-else-if="!row.disposition && choices.length"
              color="neutral"
              variant="outline"
              :label="t('huvela.payroll.late.decide')"
              @click="choose(row)"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      :title="t('huvela.payroll.late.decide')"
      :submit-label="t('huvela.payroll.late.save')"
      :loading="command.pending"
      :dirty="state.reason !== ''"
      form-id="payroll-disposition"
    >
      <UForm
        id="payroll-disposition"
        :schema="schema"
        :state="state"
        class="flex flex-col gap-4"
        @submit="submit"
      >
        <UFormField
          name="disposition"
          :label="t('huvela.payroll.late.disposition')"
          required
        >
          <USelect
            v-model="state.disposition"
            class="w-full"
            :items="choices"
          />
        </UFormField>
        <UFormField
          v-if="state.disposition === 'difference_on'"
          name="targetRunId"
          :label="t('huvela.payroll.late.target_run')"
          required
        >
          <USelect
            v-model="state.targetRunId"
            class="w-full"
            :items="targets"
          />
        </UFormField>
        <UFormField
          name="reason"
          :label="t('huvela.payroll.late.reason')"
          required
        >
          <UTextarea
            v-model="state.reason"
            class="w-full"
            maxlength="500"
          />
        </UFormField>
        <ImansFormError :message="command.message ?? ''" />
      </UForm>
    </ImansFormSlideover>
  </section>
</template>
