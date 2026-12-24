<script setup lang="ts">
import { useTimeFormat } from '../../../kernel/time';
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ relationshipId: string; team?: boolean }>();
const { t } = useI18n();
const format = useTimeFormat();
const key = 'huvela.career_promotions.';
interface Nomination { id: string; state: string; date?: string; justification?: string; version?: number; canCommunicate?: boolean }
const query = useHuvelaQuery<{ enabled: boolean; rows: Nomination[] }>(() => `/api/huvela/ui/career/${props.team ? 'team' : 'my'}-nominations`, { query: () => ({ relationshipId: props.relationshipId }) });
const jobs = useHuvelaQuery<{ id: string; title: string }[]>('/api/huvela/ui/career/jobs');
const save = useHuvelaCommand<{ targetJobId: string; date: string; justification: string; relationshipId: string }, unknown>('POST', '/api/huvela/ui/career/nominate');
const submit = useHuvelaCommand<{ nominationId: string }, unknown>('POST', '/api/huvela/ui/career/submit-nomination');
const withdraw = useHuvelaCommand<{ nominationId: string; reason: string }, unknown>('POST', '/api/huvela/ui/career/withdraw-nomination');
const communicate = useHuvelaCommand<{ nominationId: string }, unknown>('POST', '/api/huvela/ui/career/communicate-nomination');
const schema = z.object({ targetJobId: z.string().uuid(), date: z.iso.date(), justification: z.string().trim().min(1).max(4000) });
const form = reactive({ targetJobId: '', date: '', justification: '' });
const open = ref(false);
const withdrawing = ref<Nomination | null>(null);
const withdrawalOpen = computed({
  get: () => withdrawing.value !== null,
  set: (value: boolean) => {
    if (!value) withdrawing.value = null;
  },
});
const withdrawal = reactive({ reason: '' });
const withdrawalSchema = z.object({ reason: z.string().trim().min(1).max(4000) });
async function create() {
  if (await save.run({ ...form, relationshipId: props.relationshipId })) {
    open.value = false;
    Object.assign(form, { targetJobId: '', date: '', justification: '' });
    await query.refresh();
  }
}
async function send(row: Nomination) {
  if (await submit.run({ nominationId: row.id }, { expectedVersion: row.version })) await query.refresh();
}
async function release(row: Nomination) {
  if (await communicate.run({ nominationId: row.id }, { expectedVersion: row.version })) await query.refresh();
}
async function remove() {
  const row = withdrawing.value;
  if (row && await withdraw.run({ nominationId: row.id, reason: withdrawal.reason }, { expectedVersion: row.version })) {
    withdrawing.value = null;
    withdrawal.reason = '';
    await query.refresh();
  }
}
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <div class="space-y-3">
        <p>{{ t(key + 'advisory') }}</p>
        <p v-if="!data.rows.length">
          {{ t(team ? 'huvela.career.team.noNominations' : key + 'empty') }}
        </p>
        <UButton
          v-if="data.enabled"
          class="min-h-16"
          :label="t(key + 'new')"
          @click="open = true"
        />
        <ImansFormError
          v-if="submit.message || communicate.message"
          :message="submit.message ?? communicate.message ?? ''"
        />
        <UCard
          v-for="row in data.rows"
          :key="row.id"
        >
          <h3>{{ t(`${key}state.${row.state}`) }}</h3>
          <p v-if="row.date">
            {{ format.date(row.date) }}
          </p>
          <p>{{ row.justification }}</p>
          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="row.canCommunicate"
              :label="t(key + 'communicate')"
              :loading="communicate.pending"
              @click="release(row)"
            />
            <UButton
              v-if="row.state === 'draft' && data.enabled"
              class="min-h-16"
              :label="t(key + 'submit')"
              :loading="submit.pending"
              @click="send(row)"
            />
            <UButton
              v-if="row.state === 'draft' || row.state === 'pending'"
              class="min-h-16"
              variant="outline"
              :label="t(key + 'withdraw')"
              @click="withdrawing = row"
            />
          </div>
        </UCard>
      </div>
    </template>
  </HuvelaRegion>
  <ImansFormSlideover
    v-model:open="open"
    :title="t(key + 'new')"
    form-id="my-nomination"
    :submit-label="t(key + 'new')"
    :loading="save.pending"
  >
    <UForm
      id="my-nomination"
      :state="form"
      :schema="schema"
      class="space-y-4"
      @submit="create"
    >
      <UFormField
        name="targetJobId"
        :label="t(key + 'target')"
        required
      >
        <USelectMenu
          v-model="form.targetJobId"
          class="w-full"
          label-key="title"
          value-key="id"
          :items="jobs.data ?? []"
        />
      </UFormField>
      <UFormField
        name="date"
        :label="t(key + 'date')"
        required
      >
        <UInput
          v-model="form.date"
          type="date"
        />
      </UFormField>
      <UFormField
        name="justification"
        :label="t(key + 'justification')"
        required
      >
        <UTextarea
          v-model="form.justification"
          class="w-full"
        />
      </UFormField>
      <ImansFormError
        v-if="save.message"
        :message="save.message"
      />
    </UForm>
  </ImansFormSlideover>
  <ImansFormSlideover
    v-model:open="withdrawalOpen"
    :title="t(key + 'withdraw')"
    form-id="withdraw-my-nomination"
    :submit-label="t(key + 'withdraw')"
    :loading="withdraw.pending"
  >
    <UForm
      id="withdraw-my-nomination"
      :state="withdrawal"
      :schema="withdrawalSchema"
      class="space-y-4"
      @submit="remove"
    >
      <UFormField
        name="reason"
        :label="t(key + 'justification')"
        required
      >
        <UTextarea
          v-model="withdrawal.reason"
          class="w-full"
        />
      </UFormField>
      <ImansFormError
        v-if="withdraw.message"
        :message="withdraw.message"
      />
    </UForm>
  </ImansFormSlideover>
</template>
