<script setup lang="ts">
import { z } from 'zod';
import { useHuvelaCommand } from '../../kernel/screens';
import HealthQueue from './HealthQueue.vue';
import type { HealthQueue as Queue, QueueRow } from './queue';

const props = defineProps<{ queue: Queue; mode: 'quota' | 'determinations' }>();
const { t } = useI18n();
const session = useImansSession();
const key = 'huvela.occupational_health.evidence';
const quota = computed(() => props.mode === 'quota');
const open = ref(false);
const selected = ref<QueueRow>();
const file = ref<File>();
const fileError = ref(false);
const encoding = ref(false);
const state = reactive({ name: '', council: '', registration: '', jurisdiction: '', date: '', validUntil: '', functionCode: '', official: '', status: '', qualification: '', clinical: true });
const text = z.string().trim().min(1).max(180);
const base = z.object({ name: text, council: text, registration: text, date: z.iso.date() });
const schema = computed(() => quota.value
  ? base.extend({ status: z.enum(['eligible', 'not_eligible']), validUntil: z.union([z.literal(''), z.iso.date()]), qualification: z.string() })
      .refine(value => value.status !== 'eligible' || ['certified_disability', 'rehabilitated'].includes(value.qualification), { path: ['qualification'] })
  : base.extend({ functionCode: text, official: text, jurisdiction: text, clinical: z.boolean() }));
const determinations = useHuvelaCommand<Record<string, unknown>, { id: string }>('PATCH', '/api/huvela/ui/occupational-health/determinations');
const assessments = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', '/api/huvela/ui/occupational-health/quota');
const verify = useHuvelaCommand<{ id: string }, { id: string }>('PATCH', '/api/huvela/ui/occupational-health/quota');
const confirm = useImansConfirm();
async function verifyExternal(row: QueueRow) {
  if (!row.version || !await confirm({ title: t(`${key}.verify`), description: t(`${key}.verify_help`, { worker: row.name ?? t('huvela.occupational_health.worklist.restricted') }), confirmLabel: t(`${key}.verify`) })) return;
  if (await verify.run({ id: row.id }, { expectedVersion: row.version })) await props.queue.query.refresh();
}
const command = computed(() => quota.value ? assessments : determinations);
const idempotencyKey = ref('');
const options = (values: string[]) => values.map(value => ({ value, label: t(`${key}.${value}`) }));

function edit(row: QueueRow) {
  selected.value = row;
  Object.assign(state, { name: '', council: '', registration: '', jurisdiction: '', date: quota.value ? '' : row.date ?? '', validUntil: '', functionCode: '', official: '', status: '', qualification: '', clinical: true });
  file.value = undefined;
  fileError.value = false;
  idempotencyKey.value = crypto.randomUUID();
  open.value = true;
}
function pick(event: Event) {
  file.value = (event.target as HTMLInputElement).files?.[0];
  fileError.value = false;
}
function encode(selectedFile: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(selectedFile);
  });
}
async function submit() {
  const row = selected.value;
  if (!row || encoding.value) return;
  if (!file.value || file.value.size > 5_000_000 || !/\.pdf$/i.test(file.value.name)) {
    fileError.value = true;
    return;
  }
  let content: string;
  encoding.value = true;
  try {
    content = await encode(file.value);
  }
  catch {
    fileError.value = true;
    return;
  }
  finally {
    encoding.value = false;
  }
  const professional = { name: state.name, council: state.council, registration: state.registration };
  const result = quota.value
    ? await assessments.run({ relationshipId: row.relationshipId, assessedOn: state.date, validUntil: state.validUntil || null, status: state.status,
        ...(state.status === 'eligible' ? { qualification: state.qualification } : {}), assessor: professional, content }, { idempotencyKey: idempotencyKey.value })
    : await determinations.run({ examId: row.id, version: row.version, official: state.official, determinedOn: state.date, functionCode: state.functionCode,
        physician: { ...professional, jurisdiction: state.jurisdiction }, content, clinical: state.clinical });
  if (!result) return;
  open.value = false;
  file.value = undefined;
  await props.queue.query.refresh();
}
</script>

<template>
  <ImansFormError
    v-if="quota"
    :message="verify.message"
  />
  <HealthQueue
    :queue="queue"
    :icon="quota ? 'i-lucide-scale' : 'i-lucide-clipboard-pen'"
    :title="t(`huvela.occupational_health.nav.${mode}`)"
    :description="t(`huvela.occupational_health.worklist.empty_${mode}`)"
  >
    <template #action="{ row }">
      <UButton
        v-if="quota && row.state === 'unverified' && row.version"
        variant="outline"
        size="sm"
        :label="t(`${key}.verify`)"
        :disabled="verify.pending"
        @click="verifyExternal(row)"
      />
      <UButton
        v-else-if="quota ? row.relationshipId : row.version && session.can('huvela.occupational_health.exams_manage')"
        variant="outline"
        size="sm"
        :label="t(`${key}.${quota ? 'assess' : 'conclude'}`)"
        @click="edit(row)"
      />
    </template>
  </HealthQueue>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(`${key}.${quota ? 'assess' : 'conclude'}`)"
    form-id="occupational-health-evidence"
    :loading="command.pending || encoding"
  >
    <template #intro>
      {{ selected?.name }} · {{ t(`${key}.${quota ? 'quota_help' : 'fitness_help'}`) }}
    </template>
    <UForm
      id="occupational-health-evidence"
      :state="state"
      :schema="schema"
      class="flex flex-col gap-4"
      @submit="submit"
    >
      <UFormField
        name="date"
        :label="t(`${key}.date`)"
        required
      >
        <UInput
          v-model="state.date"
          type="date"
        />
      </UFormField>
      <template v-if="quota">
        <UFormField
          name="status"
          :label="t(`${key}.conclusion`)"
          required
        >
          <USelect
            v-model="state.status"
            class="w-full"
            :items="options(['eligible', 'not_eligible'])"
          />
        </UFormField>
        <UFormField
          v-if="state.status === 'eligible'"
          name="qualification"
          :label="t(`${key}.qualification`)"
          required
        >
          <USelect
            v-model="state.qualification"
            class="w-full"
            :items="options(['certified_disability', 'rehabilitated'])"
          />
        </UFormField>
        <UFormField
          name="validUntil"
          :label="t(`${key}.valid_until`)"
          :description="t(`${key}.permanent_help`)"
        >
          <UInput
            v-model="state.validUntil"
            type="date"
          />
        </UFormField>
      </template>
      <template v-else>
        <UFormField
          name="official"
          :label="t(`${key}.conclusion_code`)"
          required
        >
          <UInput
            v-model="state.official"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="functionCode"
          :label="t(`${key}.function_code`)"
          required
        >
          <UInput
            v-model="state.functionCode"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="jurisdiction"
          :label="t(`${key}.jurisdiction`)"
          required
        >
          <UInput
            v-model="state.jurisdiction"
            class="w-full"
          />
        </UFormField>
      </template>
      <UFormField
        v-for="field in (['name', 'council', 'registration'] as const)"
        :key="field"
        :name="field"
        :label="t(`${key}.${field}`)"
        required
      >
        <UInput
          v-model="state[field]"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="file"
        :label="t(`${key}.pdf`)"
        :error="fileError ? t(`${key}.invalid_pdf`) : undefined"
        required
      >
        <UInput
          type="file"
          accept="application/pdf,.pdf"
          class="w-full"
          @change="pick"
        />
      </UFormField>
      <UCheckbox
        v-if="!quota"
        v-model="state.clinical"
        :label="t(`${key}.clinical`)"
      />
      <ImansFormError :message="command.message" />
    </UForm>
  </ImansFormSlideover>
</template>
