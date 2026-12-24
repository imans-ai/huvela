<script setup lang="ts">
import { useHuvelaCommand } from '../../kernel/screens';

const props = defineProps<{ group: 'enrolments' | 'eligibility' | 'providers' }>();
const { t } = useI18n();
const session = useImansSession();
const ns = 'huvela.benefits.operations';
const groups = { enrolments: ['enrol', 'change', 'decide', 'childcare'], eligibility: ['exception'], providers: ['prepare', 'approve', 'export', 'dispatch', 'respond', 'retry'] } as const;
const fields = {
  enrol: ['relationshipId', 'planId', 'option', 'date'], change: ['enrolmentId', 'version', 'kind', 'date', 'reason', 'option', 'designationId'],
  decide: ['enrolmentId', 'version', 'caseVersion', 'outcome', 'comment'], childcare: ['enrolmentId', 'designationId', 'receiptId', 'expenseOn', 'amount'],
  exception: ['relationshipId', 'planId', 'from', 'until', 'decision', 'reason', 'evidenceId'], prepare: ['providerId', 'cutoff', 'enrolmentIds', 'from', 'to', 'continuationOfferId'],
  approve: ['fileId', 'version'], export: ['fileId', 'version'], dispatch: ['fileId', 'version', 'reference'],
  respond: ['instructionId', 'outcome', 'confirmedOn', 'reference'], retry: ['instructionId', 'cutoff'],
} as const;
type Action = keyof typeof fields;
const selected = ref<Action>('enrol');
const open = ref(false);
const form = useId();
const values = ref<Record<string, string>>({});
const fieldErrors = ref<Record<string, string>>({});
const formError = ref<string>();
const dateFields = new Set(['from', 'to', 'date', 'until', 'cutoff', 'confirmedOn', 'expenseOn']);
const command = useHuvelaCommand<Record<string, unknown>, { id: string; version?: number; csv?: string; filename?: string }>('POST', '/api/huvela/ui/benefits/operations');
const receipt = shallowRef<{ id: string; version?: number }>();
let requestKey = '';

function begin(action: Action) {
  selected.value = action;
  values.value = {};
  fieldErrors.value = {};
  formError.value = undefined;
  receipt.value = undefined;
  requestKey = crypto.randomUUID();
  open.value = true;
}

function choices(field: string) {
  if (field === 'kind') return ['option_change', 'dependant_add', 'dependant_remove', 'suspend', 'resume', 'end'];
  if (field === 'decision') return ['include', 'exclude'];
  if (field === 'outcome') return selected.value === 'decide' ? ['approved', 'rejected'] : ['acknowledged', 'rejected'];
  return [];
}

async function submit() {
  const action = selected.value;
  fieldErrors.value = {};
  formError.value = undefined;
  const payload: Record<string, unknown> = { action };
  for (const name of fields[action]) {
    const value = values.value[name]?.trim();
    if (!value || (action === 'prepare' && (name === 'from' || name === 'to'))) continue;
    payload[name] = name === 'version' || name === 'caseVersion' ? Number(value) : name === 'enrolmentIds' ? value.split(/[,\s]+/) : value;
  }
  if (action === 'prepare' && (values.value.from || values.value.to)) payload.creditPeriod = { from: values.value.from, to: values.value.to };
  const result = await command.run(payload, action === 'export' ? {} : { idempotencyKey: requestKey });
  if (!result) {
    formError.value = command.message;
    for (const path of command.fields) {
      const name = path.replace(/^creditPeriod\./, '').split('.')[0]!;
      if (!fields[action].some(field => field === name)) continue;
      fieldErrors.value[name] = (action === 'enrol' && !payload[name])
        ? t(`${ns}.required_field`, { field: t(`${ns}.${name}`) })
        : t(`${ns}.invalid_field`, { field: t(`${ns}.${name}`) });
    }
    return;
  }
  receipt.value = { id: result.id, version: result.version };
  if (result.csv && result.filename) {
    const url = URL.createObjectURL(new Blob([result.csv], { type: 'text/csv;charset=utf-8' }));
    const download = document.createElement('a');
    download.href = url;
    download.download = result.filename;
    download.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  open.value = false;
}
</script>

<template>
  <section
    v-if="session.can('huvela.benefits.manage')"
    class="space-y-4"
  >
    <div class="flex flex-wrap gap-2">
      <UButton
        v-for="action in groups[props.group]"
        :key="action"
        variant="outline"
        :label="t(`${ns}.${action}`)"
        @click="begin(action)"
      />
    </div>
    <UAlert
      v-if="receipt"
      :description="t(`${ns}.saved`, { id: receipt.id, version: receipt.version ?? '—' })"
    />
    <ImansFormSlideover
      v-model:open="open"
      :title="t(`${ns}.${selected}`)"
      :form-id="form"
      :submit-label="t(`${ns}.${selected}`)"
      :loading="command.pending"
    >
      <UForm
        :id="form"
        :state="values"
        class="space-y-4"
        @submit="submit"
      >
        <UFormField
          v-for="field in fields[selected]"
          :key="field"
          :name="field"
          :label="t(`${ns}.${field}`)"
          :required="selected === 'enrol'"
          :error="fieldErrors[field]"
        >
          <USelect
            v-if="choices(field).length"
            v-model="values[field]"
            :items="choices(field).map(value => ({ value, label: t(`${ns}.values.${value}`) }))"
            class="w-full"
          />
          <UInput
            v-else
            v-model="values[field]"
            :type="dateFields.has(field) ? 'date' : 'text'"
            class="w-full"
          />
        </UFormField>
        <ImansFormError :message="formError" />
      </UForm>
    </ImansFormSlideover>
  </section>
</template>
