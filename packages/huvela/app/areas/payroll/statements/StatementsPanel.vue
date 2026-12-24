<script setup lang="ts">
/**
 * The statements of an accepted run, by person, and the two facts that close it: publish the ready
 * statements (the employer's act; each becomes a Document issued for its Person, and one that
 * replaces a published statement says why), withhold one with a reason, record payment evidence or
 * waive it with a reason, and close the run once the result is accepted and publication and payment
 * are complete or waived. People get a generic notice; the document is theirs to open in For me ›
 * My statements. People outside the viewer's access are counted, never named.
 */
import { computed, reactive, ref, watch } from 'vue';
import { z } from 'zod';
import { toBase64 } from '../../../kernel/documents';
import { HuvelaRegion, HuvelaTable, useHuvelaCommand } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import ReasonForm from '../runs/ReasonForm.vue';
import type { RunDetail } from '../runs/types';
import { closeRunUrl, evidenceWaiverUrl, paymentsUrl, publishUrl, useRunStatements, withholdUrl } from './queries';
import type { RunStatementRow, StatementState } from './types';

interface PaymentForm {
  paidOn: string;
  confirmsAll: boolean;
  note: string;
  onBehalfOf: string;
}

const props = defineProps<{ run: RunDetail }>();
const emit = defineEmits<{ changed: [] }>();
const { t } = useI18n();
const dates = useTimeFormat();
const session = useImansSession();
const statements = useRunStatements(() => props.run.id);
const canPublish = computed(() => session.can('huvela.payroll.publish') && (props.run.state === 'result_accepted' || props.run.state === 'closed'));
const canPrepare = computed(() => session.can('huvela.payroll.prepare') && props.run.state === 'result_accepted');
const publish = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => publishUrl(props.run.id));
const withhold = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => withholdUrl(withholding.value?.id ?? ''));
const payment = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => paymentsUrl(props.run.id));
const waiver = useHuvelaCommand<Record<string, unknown>, unknown>('POST', () => evidenceWaiverUrl(props.run.id));
const close = useHuvelaCommand<Record<string, never>, unknown>('POST', () => closeRunUrl(props.run.id));
const publishing = ref<readonly string[] | null>(null);
const publishOpen = ref(false);
const publishState = reactive({ supersedeReason: '' });
const withholding = ref<RunStatementRow | null>(null);
const withholdOpen = ref(false);
const waiveFact = ref<'publication' | 'payment'>('payment');
const waiveOpen = ref(false);
const paymentOpen = ref(false);
const paymentState = reactive<PaymentForm>({ paidOn: '', confirmsAll: true, note: '', onBehalfOf: '' });
const receipt = ref<File | null | undefined>(null);
const paymentSchema = z.object({ paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

const ready = computed(() => (statements.data?.statements ?? []).filter(row => row.state === 'ready'));
const publicationDone = computed(() => props.run.publication === 'complete' || props.run.publication === 'waived');
const paymentDone = computed(() => props.run.payment === 'confirmed' || props.run.payment === 'waived');
const closable = computed(() => publicationDone.value && paymentDone.value);
const STATE_COLORS: Record<StatementState, 'success' | 'warning' | 'neutral' | 'info'> = { ready: 'info', published: 'success', withheld: 'warning', superseded: 'neutral' };

const columns = computed(() => [
  { accessorKey: 'personName', header: t('huvela.payroll.statements.fields.person') },
  { id: 'kind', header: t('huvela.payroll.statements.fields.kind') },
  { id: 'state', header: t('huvela.payroll.statements.fields.state') },
  { id: 'questions', header: t('huvela.payroll.statements.fields.questions') },
  { id: 'actions', header: '' },
]);

watch(paymentOpen, (opened) => {
  if (!opened) return;
  Object.assign(paymentState, { paidOn: props.run.paymentDate, confirmsAll: true, note: '', onBehalfOf: '' });
  receipt.value = null;
});

async function done() {
  await statements.refresh();
  emit('changed');
}

function startPublish(ids: readonly string[] | null) {
  publishing.value = ids;
  publishState.supersedeReason = '';
  publishOpen.value = true;
}

async function onPublish() {
  const body = { runId: props.run.id, statementIds: publishing.value, supersedeReason: publishState.supersedeReason.trim() || null };
  if (await publish.run(body, { expectedVersion: props.run.version })) {
    publishOpen.value = false;
    await done();
  }
}

function startWithhold(row: RunStatementRow) {
  withholding.value = row;
  withholdOpen.value = true;
}

async function submitWithhold(reason: string): Promise<string | null> {
  const row = withholding.value;
  if (!row) return null;
  if (!(await withhold.run({ statementId: row.id, reason }, { expectedVersion: row.version }))) return withhold.message ?? '';
  await done();
  return null;
}

function startWaiver(fact: 'publication' | 'payment') {
  waiveFact.value = fact;
  waiveOpen.value = true;
}

async function submitWaiver(reason: string): Promise<string | null> {
  if (!(await waiver.run({ runId: props.run.id, fact: waiveFact.value, reason }, { expectedVersion: props.run.version }))) return waiver.message ?? '';
  await done();
  return null;
}

async function onPayment() {
  const file = receipt.value ? { name: receipt.value.name, content: toBase64(new Uint8Array(await receipt.value.arrayBuffer())) } : null;
  const body = {
    runId: props.run.id,
    paidOn: paymentState.paidOn,
    confirmsAll: paymentState.confirmsAll,
    note: paymentState.note.trim() || null,
    onBehalfOf: paymentState.onBehalfOf.trim() || null,
    file,
  };
  if (await payment.run(body, { expectedVersion: props.run.version })) {
    paymentOpen.value = false;
    await done();
  }
}

async function onClose() {
  if (await close.run({}, { expectedVersion: props.run.version })) emit('changed');
}
</script>

<template>
  <section class="flex flex-col gap-4">
    <ImansSectionHeader
      :title="t('huvela.payroll.statements.title')"
      :description="t('huvela.payroll.statements.description')"
    >
      <template #actions>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-if="canPublish && ready.length > 0"
            icon="i-lucide-send"
            :label="t('huvela.payroll.statements.publish_ready', ready.length)"
            @click="startPublish(null)"
          />
          <UButton
            v-if="canPrepare"
            color="neutral"
            variant="outline"
            icon="i-lucide-banknote"
            :label="t('huvela.payroll.statements.record_payment')"
            @click="paymentOpen = true"
          />
          <UButton
            v-if="canPrepare"
            color="neutral"
            variant="outline"
            icon="i-lucide-lock"
            :disabled="!closable"
            :loading="close.pending"
            :label="t('huvela.payroll.statements.close_run')"
            @click="onClose"
          />
        </div>
      </template>
    </ImansSectionHeader>
    <ImansFormError :message="close.message ?? ''" />
    <dl class="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
      <div class="flex flex-col gap-1 rounded-md border border-default p-3">
        <dt class="text-sm text-muted">
          {{ t('huvela.payroll.statements.publication') }}
        </dt>
        <dd class="flex flex-wrap items-center gap-2">
          <UBadge
            variant="subtle"
            :color="publicationDone ? 'success' : 'neutral'"
            :label="t(`huvela.payroll.statements.publication_states.${run.publication}`)"
          />
          <span
            v-if="run.publicationReason"
            class="text-sm"
          >{{ run.publicationReason }}</span>
          <UButton
            v-if="canPrepare && !publicationDone"
            color="neutral"
            variant="ghost"
            :label="t('huvela.payroll.statements.waive_publication')"
            @click="startWaiver('publication')"
          />
        </dd>
      </div>
      <div class="flex flex-col gap-1 rounded-md border border-default p-3">
        <dt class="text-sm text-muted">
          {{ t('huvela.payroll.statements.payment') }}
        </dt>
        <dd class="flex flex-wrap items-center gap-2">
          <UBadge
            variant="subtle"
            :color="paymentDone ? 'success' : 'neutral'"
            :label="t(`huvela.payroll.statements.payment_states.${run.payment}`)"
          />
          <span
            v-if="run.paymentReason"
            class="text-sm"
          >{{ run.paymentReason }}</span>
          <UButton
            v-if="canPrepare && !paymentDone"
            color="neutral"
            variant="ghost"
            :label="t('huvela.payroll.statements.waive_payment')"
            @click="startWaiver('payment')"
          />
        </dd>
      </div>
    </dl>
    <HuvelaRegion
      :query="statements"
      :empty="{ icon: 'i-lucide-receipt-text', title: t('huvela.payroll.statements.empty_title'), description: t('huvela.payroll.statements.empty_description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <p
            v-if="data.statements.length === 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.payroll.statements.empty_description') }}
          </p>
          <HuvelaTable
            v-else
            :data="data.statements"
            :caption="t('huvela.payroll.statements.caption', { period: run.periodKey })"
          >
            <template #table>
              <UTable
                :data="[...data.statements]"
                :columns="columns"
                :caption="t('huvela.payroll.statements.caption', { period: run.periodKey })"
              >
                <template #personName-cell="{ row }">
                  <span class="font-medium text-highlighted">{{ row.original.personName }}</span>
                </template>
                <template #kind-cell="{ row }">
                  {{ t(`huvela.payroll.statement_kinds.${row.original.kind}`) }}
                </template>
                <template #state-cell="{ row }">
                  <div class="flex flex-col gap-1">
                    <UBadge
                      class="self-start"
                      variant="subtle"
                      :color="STATE_COLORS[row.original.state]"
                      :label="t(`huvela.payroll.statements.states.${row.original.state}`)"
                    />
                    <span
                      v-if="row.original.publishedAt"
                      class="text-sm text-muted"
                    >{{ dates.instant(row.original.publishedAt) }}</span>
                    <span
                      v-if="row.original.withheldReason"
                      class="text-sm"
                    >{{ row.original.withheldReason }}</span>
                    <span
                      v-if="row.original.supersedeReason"
                      class="text-sm"
                    >{{ t('huvela.payroll.statements.supersede_line', { reason: row.original.supersedeReason }) }}</span>
                  </div>
                </template>
                <template #questions-cell="{ row }">
                  <span v-if="row.original.openQuestions > 0">{{ t('huvela.payroll.statements.open_questions', row.original.openQuestions) }}</span>
                  <span
                    v-else
                    class="text-muted"
                  >—</span>
                </template>
                <template #actions-cell="{ row }">
                  <div class="flex justify-end gap-2">
                    <UButton
                      v-if="canPublish && row.original.state === 'ready'"
                      color="neutral"
                      variant="ghost"
                      :label="t('huvela.payroll.statements.withhold')"
                      @click="startWithhold(row.original)"
                    />
                    <UButton
                      v-if="canPublish && row.original.state === 'withheld'"
                      color="neutral"
                      variant="outline"
                      :label="t('huvela.payroll.statements.publish_one')"
                      @click="startPublish([row.original.id])"
                    />
                  </div>
                </template>
              </UTable>
            </template>
            <template #card="{ row }">
              <div class="flex flex-col gap-2">
                <span class="font-medium text-highlighted">{{ row.personName }}</span>
                <span class="text-sm">{{ t(`huvela.payroll.statement_kinds.${row.kind}`) }}</span>
                <div class="flex flex-wrap items-center gap-2">
                  <UBadge
                    variant="subtle"
                    :color="STATE_COLORS[row.state]"
                    :label="t(`huvela.payroll.statements.states.${row.state}`)"
                  />
                  <span
                    v-if="row.publishedAt"
                    class="text-sm text-muted"
                  >{{ dates.instant(row.publishedAt) }}</span>
                </div>
                <span
                  v-if="row.withheldReason"
                  class="text-sm"
                >{{ row.withheldReason }}</span>
                <span
                  v-if="row.openQuestions > 0"
                  class="text-sm"
                >{{ t('huvela.payroll.statements.open_questions', row.openQuestions) }}</span>
                <div class="flex flex-wrap gap-2">
                  <UButton
                    v-if="canPublish && row.state === 'ready'"
                    color="neutral"
                    variant="outline"
                    :label="t('huvela.payroll.statements.withhold')"
                    @click="startWithhold(row)"
                  />
                  <UButton
                    v-if="canPublish && row.state === 'withheld'"
                    color="neutral"
                    variant="outline"
                    :label="t('huvela.payroll.statements.publish_one')"
                    @click="startPublish([row.id])"
                  />
                </div>
              </div>
            </template>
          </HuvelaTable>
          <p
            v-if="data.outsideAccess > 0"
            class="text-sm text-muted"
          >
            {{ t('huvela.payroll.statements.outside_access', data.outsideAccess) }}
          </p>
          <div
            v-if="data.evidence.length > 0"
            class="flex flex-col gap-1"
          >
            <h3 class="font-medium text-highlighted">
              {{ t('huvela.payroll.statements.evidence') }}
            </h3>
            <ul class="flex flex-col gap-1 text-sm">
              <li
                v-for="item in data.evidence"
                :key="item.id"
              >
                {{ t(`huvela.payroll.statements.evidence_line.${item.scope}`, { date: dates.date(item.paidOn), at: dates.instant(item.recordedAt) }) }}
                <template v-if="item.onBehalfOf">
                  · {{ item.onBehalfOf }}
                </template>
              </li>
            </ul>
          </div>
        </div>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="publishOpen"
      :title="t('huvela.payroll.statements.publish_title')"
      form-id="payroll-publish"
      :submit-label="t('huvela.payroll.statements.publish')"
      :loading="publish.pending"
      :dirty="publishState.supersedeReason !== ''"
    >
      <template #intro>
        {{ t('huvela.payroll.statements.publish_intro', publishing ? publishing.length : ready.length) }}
      </template>
      <UForm
        id="payroll-publish"
        :state="publishState"
        class="flex flex-col gap-4"
        @submit="onPublish"
      >
        <UFormField
          name="supersedeReason"
          :label="t('huvela.payroll.statements.supersede_reason')"
          :description="t('huvela.payroll.statements.supersede_reason_help')"
        >
          <UTextarea
            v-model="publishState.supersedeReason"
            class="w-full"
            :rows="2"
            maxlength="500"
          />
        </UFormField>
        <ImansFormError :message="publish.message ?? ''" />
      </UForm>
    </ImansFormSlideover>
    <ImansFormSlideover
      v-model:open="paymentOpen"
      :title="t('huvela.payroll.statements.payment_title')"
      form-id="payroll-payment"
      :submit-label="t('huvela.payroll.statements.record_payment')"
      :loading="payment.pending"
      :dirty="paymentState.note !== '' || paymentState.onBehalfOf !== '' || !!receipt"
    >
      <template #intro>
        {{ t('huvela.payroll.statements.payment_intro') }}
      </template>
      <UForm
        id="payroll-payment"
        :schema="paymentSchema"
        :state="paymentState"
        class="flex flex-col gap-4"
        @submit="onPayment"
      >
        <UFormField
          name="paidOn"
          :label="t('huvela.payroll.fields.paid_on')"
          required
        >
          <UInput
            v-model="paymentState.paidOn"
            class="w-full"
            type="date"
          />
        </UFormField>
        <UFormField
          name="confirmsAll"
          :description="t('huvela.payroll.statements.confirms_all_help')"
        >
          <USwitch
            v-model="paymentState.confirmsAll"
            :label="t('huvela.payroll.statements.confirms_all')"
          />
        </UFormField>
        <UFormField
          name="onBehalfOf"
          :label="t('huvela.payroll.statements.on_behalf_of')"
          :description="t('huvela.payroll.statements.on_behalf_of_help')"
        >
          <UInput
            v-model="paymentState.onBehalfOf"
            class="w-full"
            maxlength="160"
          />
        </UFormField>
        <UFormField
          name="file"
          :label="t('huvela.payroll.statements.receipt')"
          :description="t('huvela.payroll.statements.receipt_help')"
        >
          <UFileUpload
            v-model="receipt"
            class="w-full"
            accept=".pdf,application/pdf,image/png,image/jpeg"
            layout="list"
            :label="t('huvela.payroll.statements.receipt_drop')"
          />
        </UFormField>
        <UFormField
          name="note"
          :label="t('huvela.payroll.fields.note')"
        >
          <UTextarea
            v-model="paymentState.note"
            class="w-full"
            :rows="2"
            maxlength="1000"
          />
        </UFormField>
        <ImansFormError :message="payment.message ?? ''" />
      </UForm>
    </ImansFormSlideover>
    <ReasonForm
      v-model:open="withholdOpen"
      :title="t('huvela.payroll.statements.withhold_title')"
      :intro="t('huvela.payroll.statements.withhold_intro', { name: withholding?.personName ?? '' })"
      :label="t('huvela.payroll.fields.reason')"
      :submit-label="t('huvela.payroll.statements.withhold')"
      :min-length="3"
      :submit="submitWithhold"
    />
    <ReasonForm
      v-model:open="waiveOpen"
      :title="t(`huvela.payroll.statements.waive_${waiveFact}`)"
      :intro="t(`huvela.payroll.statements.waive_intro.${waiveFact}`)"
      :label="t('huvela.payroll.fields.reason')"
      :submit-label="t('huvela.payroll.statements.waive')"
      :submit="submitWaiver"
    />
  </section>
</template>
