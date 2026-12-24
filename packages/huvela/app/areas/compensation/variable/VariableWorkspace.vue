<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

interface Plan { id: string; name: string; currency: string; kind: string }
interface Version { id: string; state: string; terms: { period: { from: string; to: string }; payments: string[]; shape: { kind: string } }; warnings: string[] }
interface Run { id: string; state: string; version: number; installment: number }
interface Award { id: string; personName?: string | null; amount?: string | null; currency?: string; missing?: string[]; payment?: string; decision?: string; delivery?: string; settlement?: string; deliveryReason?: string | null; version?: number }
interface Workspace {
  plans: (Plan & { target?: string | null; versionId?: string })[];
  plan?: Plan | null;
  versions?: Version[];
  versionId?: string | null;
  runs?: Run[];
  run?: Run | null;
  awards: Award[];
  budgets?: { id: string; year: number; amount: string; currency: string }[];
}

const props = defineProps<{ mode: 'plans' | 'plan' | 'version' | 'run' | 'spot' | 'mine' | 'team' }>();
const { t } = useI18n();
const route = useRoute();
const key = 'huvela.compensation.variable';
const label = (code: string) => t(`${key}.${code}`);
const base = '/api/huvela/ui/compensation/variable';
const directory = '/huvela/compensation/variable';
const query = useHuvelaQuery<Workspace>(() => {
  if (props.mode === 'mine') return `${base}-mine`;
  const params = new URLSearchParams();
  for (const [param, value] of [['planId', route.params.planId], ['versionId', route.params.v], ['runId', route.params.runId]] as const) {
    if (typeof value === 'string') params.set(param, value);
  }
  if (props.mode === 'spot') params.set('spot', 'true');
  return `${base}?${params}`;
});
const command = useHuvelaCommand<Record<string, unknown>, { id?: string; export?: readonly Record<string, unknown>[] }>('POST', () => props.mode === 'team' ? `${base}-nomination` : base);

interface Field { key: string; type?: 'date'; options?: readonly string[]; optional?: boolean }
const open = ref(false);
const title = ref('');
const fields = ref<Field[]>([]);
const values = reactive<Record<string, string>>({});
const error = ref('');
const formId = 'variable-pay-action';
const pending = command.pending;
const instrumentId = ref('');
const classificationId = ref('');
let payload: (values: Record<string, string>) => Record<string, unknown> = () => ({});

function form(action: string, inputs: Field[], make: typeof payload, initial: Record<string, string> = {}) {
  title.value = action;
  fields.value = inputs;
  for (const input of inputs) values[input.key] = initial[input.key] ?? input.options?.[0] ?? '';
  payload = make;
  error.value = '';
  open.value = true;
}

async function send() {
  const input = Object.fromEntries(fields.value.map(field => [field.key, (values[field.key] ?? '').trim()]));
  if (fields.value.some(field => !field.optional && !input[field.key])) {
    error.value = label('errors.required_text');
    return;
  }
  const written = await command.run(payload(input));
  if (!written) {
    error.value = command.message ?? '';
    return;
  }
  if (written.id && title.value === 'instrument') instrumentId.value = written.id;
  if (written.id && title.value === 'classify') classificationId.value = written.id;
  if (written.export?.length) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(written.export, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'variable-pay-instructions.json';
    link.click();
    URL.revokeObjectURL(url);
  }
  open.value = false;
  if (props.mode !== 'team') await query.refresh();
}

function planForm() {
  form('new_plan', [{ key: 'name' }, { key: 'legalEntityId' }, { key: 'currency' }, { key: 'kind', options: ['bonus', 'commission', 'profit_sharing', 'retention', 'lump_sum'] }, { key: 'payElementClass' }], v => ({ action: 'plan', ...v }));
}

function versionForm(plan: Plan) {
  form('publish', [{ key: 'from', type: 'date' }, { key: 'to', type: 'date' }, { key: 'payment', type: 'date' }, { key: 'shape', options: ['flat_amount', 'imported_amount', 'target_x_curve', 'pool_distribution'] }, { key: 'amount', optional: true }, { key: 'measure', optional: true }, { key: 'proration', options: ['none', 'days', 'months'] }, { key: 'instrumentId', optional: true }, { key: 'classificationId', optional: true }], (v) => {
    const shape = v.shape === 'imported_amount'
      ? { kind: v.shape }
      : v.shape === 'pool_distribution'
        ? { kind: v.shape, amount: v.amount, split: 'equal' }
        : v.shape === 'target_x_curve'
          ? { kind: v.shape, cap: '1', measures: [{ code: v.measure, weight: '1', curve: [{ at: '0', payout: '0' }, { at: '1', payout: '1' }] }] }
          : { kind: v.shape, amount: v.amount };
    return { action: 'publish', planId: plan.id, instrumentId: v.instrumentId || undefined, classificationId: v.classificationId || undefined, terms: { period: { from: v.from, to: v.to }, payments: [v.payment], shape, eligibility: [], proration: v.proration, ...(v.shape === 'target_x_curve' ? { target: { amount: v.amount } } : {}) } };
  }, { shape: plan.kind === 'commission' ? 'imported_amount' : 'flat_amount', instrumentId: instrumentId.value, classificationId: classificationId.value });
}

function instrumentForm(plan: Plan) {
  form('instrument', [{ key: 'kind', options: ['joint_committee', 'collective_agreement'] }, { key: 'parties' }, { key: 'from', type: 'date' }, { key: 'to', type: 'date' }, { key: 'payment', type: 'date' }, { key: 'rulesDocument' }, { key: 'filingEvidence' }, { key: 'unionRepresentative', optional: true }, { key: 'clauseVersion', optional: true }], v => ({
    action: 'instrument', planId: plan.id, instrument: { kind: v.kind, parties: (v.parties ?? '').split(',').map(party => party.trim()).filter(Boolean), from: v.from, to: v.to, signedOn: v.payment, rulesDocument: v.rulesDocument, filingEvidence: v.filingEvidence, unionRepresentative: v.unionRepresentative || undefined, clauseVersion: v.clauseVersion || undefined },
  }));
}

function classificationForm(plan: Plan) {
  form('classify', [{ key: 'nature', options: ['salary', 'non_salary_award', 'profit_sharing', 'unclassified'] }, { key: 'from', type: 'date' }, { key: 'ordinaryBar', optional: true }, { key: 'superiorResult', optional: true }, { key: 'liberality', optional: true }, { key: 'evidence', optional: true }], v => ({
    action: 'classify', planId: plan.id, on: v.from, classification: { nature: v.nature, ordinaryBar: v.ordinaryBar || undefined, superiorResult: v.superiorResult || undefined, liberality: v.liberality || undefined, evidence: v.evidence || undefined },
  }));
}

function resultForm(version: Version) {
  const imported = version.terms.shape.kind === 'imported_amount';
  form('record_results', [{ key: 'measure' }, { key: 'scopeRef' }, { key: 'amount', optional: true }, { key: 'evidence' }], v => ({ action: 'results', versionId: version.id, results: [{ measure: v.measure, scopeRef: v.scopeRef, value: v.amount || null, source: imported ? 'import' : 'manual', evidence: v.evidence }] }), { measure: imported ? 'amount' : '' });
}

function nominationForm() {
  form('nominate', [{ key: 'budgetId' }, { key: 'relationshipId' }, { key: 'nominatorRelationshipId' }, { key: 'amount' }, { key: 'reason' }, { key: 'payment', type: 'date' }, { key: 'payElementClass' }], v => v);
}

function awardAction(row: Award, action: 'adjust' | 'withdraw' | 'recovery' | 'settlement' | 'confirm') {
  const inputs: Field[] = action === 'settlement'
    ? []
    : action === 'confirm'
      ? [{ key: 'payment', type: 'date' }, { key: 'evidence' }]
      : [...(action !== 'withdraw' ? [{ key: 'amount', optional: action === 'adjust' }] : []), { key: 'reason' }];
  form(action, inputs, v => ({ action: action === 'confirm' ? 'settlement' : action, awardId: row.id, version: row.version,
    ...(action === 'confirm' ? { confirmation: { state: 'paid', paidOn: v.payment, evidence: v.evidence } } : {}),
    ...(action === 'adjust' || action === 'recovery' ? { amount: v.amount || null } : {}), ...(v.reason ? { reason: v.reason } : {}),
  }));
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <UButton
      v-if="mode === 'team' || mode === 'plans' || mode === 'spot'"
      class="self-start"
      @click="mode === 'team' ? nominationForm() : mode === 'plans' ? planForm() : form('budget', [{ key: 'legalEntityId' }, { key: 'unitId' }, { key: 'year' }, { key: 'currency' }, { key: 'amount' }], (v) => ({ ...v, action: 'budget', year: Number(v.year) }))"
    >
      {{ label(mode === 'team' ? 'nominate' : mode === 'plans' ? 'new_plan' : 'budget') }}
    </UButton>
    <HuvelaRegion
      v-if="mode !== 'team'"
      :query="query"
      :empty="{ icon: 'i-lucide-award', title: label('empty'), description: label('empty_detail') }"
    >
      <template #default="{ data }">
        <ul
          v-if="mode === 'plans'"
          class="flex flex-col gap-2"
        >
          <li
            v-for="plan in data.plans"
            :key="plan.id"
          >
            <UButton
              :to="`${directory}/${plan.id}`"
              variant="soft"
            >
              {{ plan.name }} · {{ plan.currency }}
            </UButton>
          </li>
        </ul>
        <div
          v-if="mode === 'plan' && data.plan"
          class="flex flex-col gap-3"
        >
          <p>{{ data.plan.name }} · {{ data.plan.currency }}</p>
          <div
            v-for="plan in [data.plan]"
            :key="plan.id"
            class="flex flex-wrap gap-2"
          >
            <UButton @click="versionForm(plan)">
              {{ label('publish') }}
            </UButton>
            <UButton
              variant="soft"
              @click="instrumentForm(plan)"
            >
              {{ label('instrument') }}
            </UButton>
            <UButton
              variant="soft"
              @click="classificationForm(plan)"
            >
              {{ label('classify') }}
            </UButton>
          </div>
          <ul class="flex flex-col gap-2">
            <li
              v-for="version in data.versions"
              :key="version.id"
            >
              <UButton
                :to="`${directory}/${data.plan.id}/versions/${version.id}`"
                variant="soft"
              >
                {{ version.terms.period.from }} – {{ version.terms.period.to }} · {{ label(`states.${version.state}`) }}
              </UButton>
            </li>
          </ul>
        </div>
        <template v-if="mode === 'version'">
          <div
            v-for="version in data.versions?.filter((item) => item.id === data.versionId)"
            :key="version.id"
            class="flex flex-col gap-3"
          >
            <UBadge
              class="self-start"
              variant="soft"
            >
              {{ label(`states.${version.state}`) }}
            </UBadge>
            <UAlert
              v-for="warning in version.warnings"
              :key="warning"
              :title="label(`errors.${warning}`)"
            />
            <UButton
              v-if="version.state === 'approved'"
              class="self-start"
              @click="resultForm(version)"
            >
              {{ label('record_results') }}
            </UButton>
            <UButton
              v-if="version.state === 'approved'"
              class="self-start"
              @click="form('calculate', [{ key: 'installment' }], (v) => ({ action: 'calculate', versionId: version.id, installment: Number(v.installment) }), { installment: '1' })"
            >
              {{ label('calculate') }}
            </UButton>
          </div>
          <ul class="flex flex-col gap-2">
            <li
              v-for="run in data.runs"
              :key="run.id"
            >
              <UButton
                :to="`${directory}/runs/${run.id}`"
                variant="soft"
              >
                {{ label('installment') }} {{ run.installment }} · {{ label(`states.${run.state}`) }}
              </UButton>
            </li>
          </ul>
        </template>
        <div
          v-if="data.run"
          class="flex flex-wrap items-center gap-2"
        >
          <UBadge variant="soft">
            {{ label(`states.${data.run.state}`) }}
          </UBadge>
          <UButton
            v-if="['calculated', 'in_review'].includes(data.run.state)"
            @click="form('submit', [], () => ({ action: 'submit', runId: data.run?.id, version: data.run?.version }))"
          >
            {{ label('submit') }}
          </UButton>
          <template v-if="['approved', 'delivering', 'closed'].includes(data.run.state)">
            <UButton @click="form('deliver', [], () => ({ action: 'delivery', runId: data.run?.id, channel: 'payroll' }))">
              {{ label('deliver') }}
            </UButton>
            <UButton
              variant="soft"
              @click="form('export', [], () => ({ action: 'delivery', runId: data.run?.id, channel: 'export' }))"
            >
              {{ label('export') }}
            </UButton>
          </template>
        </div>
        <ul
          v-if="data.budgets?.length"
          class="flex flex-col gap-2"
        >
          <li
            v-for="budget in data.budgets"
            :key="budget.id"
          >
            {{ budget.year }} · {{ budget.amount }} {{ budget.currency }} · {{ label('budgetId') }}: <code>{{ budget.id }}</code>
          </li>
        </ul>
        <ul
          v-if="mode === 'mine' && data.plans.length"
          class="flex flex-col gap-2"
        >
          <li
            v-for="plan in data.plans"
            :key="plan.versionId"
            class="flex min-h-16 flex-col gap-1 border-b border-default pb-2"
          >
            <span>{{ plan.name }}</span>
            <span>{{ plan.target ?? '—' }}</span>
          </li>
        </ul>
        <ul
          v-if="data.awards.length"
          class="flex flex-col gap-3"
        >
          <li
            v-for="row in data.awards"
            :key="row.id"
            class="flex min-h-16 flex-col gap-2 border-b border-default pb-3"
          >
            <span>{{ row.payment }} · {{ row.amount ?? '—' }} {{ row.currency }}</span>
            <span
              v-if="mode !== 'mine'"
              class="text-muted"
            >{{ row.personName ?? t('huvela.people.management.unknown_person') }}</span>
            <span>{{ [row.decision, row.delivery, row.settlement].filter(Boolean).map((state) => label(`states.${state}`)).join(' · ') }}</span>
            <span v-if="row.missing?.length">{{ label('missing') }}: {{ row.missing.join(', ') }}</span>
            <span v-if="row.deliveryReason">{{ row.deliveryReason }}</span>
            <div
              v-if="mode !== 'mine'"
              class="flex flex-wrap gap-2"
            >
              <UButton
                v-if="data.run && ['calculated', 'in_review'].includes(data.run.state)"
                variant="soft"
                @click="awardAction(row, 'adjust')"
              >
                {{ label('adjust') }}
              </UButton>
              <UButton
                v-if="mode === 'spot' && row.decision === 'approved' && row.delivery === 'pending'"
                variant="soft"
                @click="form('export', [], () => ({ action: 'spot_delivery', awardId: row.id, channel: 'export' }))"
              >
                {{ label('export') }}
              </UButton>
              <UButton
                v-if="row.delivery === 'accepted'"
                variant="soft"
                @click="awardAction(row, 'settlement')"
              >
                {{ label('settlement') }}
              </UButton>
              <UButton
                v-if="row.delivery === 'exported' && row.settlement !== 'paid'"
                variant="soft"
                @click="awardAction(row, 'confirm')"
              >
                {{ label('confirm') }}
              </UButton>
              <UButton
                v-if="row.decision === 'approved' && row.settlement !== 'paid' && row.delivery !== 'exported'"
                variant="soft"
                @click="awardAction(row, 'withdraw')"
              >
                {{ label('withdraw') }}
              </UButton>
              <UButton
                v-if="row.settlement === 'paid'"
                variant="soft"
                @click="awardAction(row, 'recovery')"
              >
                {{ label('recovery') }}
              </UButton>
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      :title="label(title)"
      :form-id="formId"
      :submit-label="label('save')"
      :loading="pending"
    >
      <UForm
        :id="formId"
        :state="values"
        class="flex flex-col gap-4"
        @submit="send"
      >
        <UFormField
          v-for="field in fields"
          :key="field.key"
          :label="label(field.key)"
          :name="field.key"
          :required="!field.optional"
        >
          <USelect
            v-if="field.options"
            v-model="values[field.key]"
            class="w-full"
            :items="field.options.map((value) => ({ label: label(`choices.${value}`), value }))"
          />
          <UInput
            v-else
            v-model="values[field.key]"
            class="w-full"
            :type="field.type ?? 'text'"
          />
        </UFormField>
        <ImansFormError :message="error" />
      </UForm>
    </ImansFormSlideover>
  </div>
</template>
