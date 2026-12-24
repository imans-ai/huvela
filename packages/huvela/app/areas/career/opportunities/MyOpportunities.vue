<script setup lang="ts">
import { useTimeFormat } from '../../../kernel/time';
import { z } from 'zod';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ relationshipId: string }>();
const { t } = useI18n();
const format = useTimeFormat();
const key = 'huvela.career_opportunities.';
interface Opportunity { id: string; title: string; description: string; closesOn: string; release: string }
interface Activity { id: string; opportunityId: string; title: string; state: string; version: number }
interface Participation extends Activity { hostStatement: string | null; personStatement: string | null; disagreement: boolean }
const params = () => ({ relationshipId: props.relationshipId });
const offers = useHuvelaQuery<Opportunity[]>('/api/huvela/ui/career/opportunities', { query: params, isEmpty: rows => !rows.length });
const activity = useHuvelaQuery<{ expressions: Activity[]; participations: Participation[] }>('/api/huvela/ui/career/opportunity-activity', { query: params });
const express = useHuvelaCommand<{ opportunityId: string; relationshipId: string; note?: string }, unknown>('POST', '/api/huvela/ui/career/express-interest');
const withdraw = useHuvelaCommand<{ expressionId: string }, unknown>('POST', '/api/huvela/ui/career/withdraw-interest');
const complete = useHuvelaCommand<{ participationId: string; statement: string; disagreement: boolean }, unknown>('POST', '/api/huvela/ui/career/complete-participation');
const form = reactive({ statement: '', disagreement: false });
const action = ref<{ offer: Opportunity } | { participation: Participation } | null>(null);
const open = computed({
  get: () => action.value !== null,
  set: (value: boolean) => {
    if (!value) action.value = null;
  },
});
const isCompletion = computed(() => action.value !== null && 'participation' in action.value);
const schema = computed(() => z.object({ statement: z.string().trim().min(isCompletion.value ? 1 : 0).max(4000), disagreement: z.boolean() }));
const actionLabel = computed(() => t(key + (isCompletion.value ? 'confirm_completion' : 'express')));
async function submit() {
  const current = action.value;
  if (!current) return;
  const saved = 'offer' in current
    ? await express.run({ ...params(), opportunityId: current.offer.id, note: form.statement.trim() || undefined })
    : await complete.run({ participationId: current.participation.id, ...form }, { expectedVersion: current.participation.version });
  if (saved) {
    action.value = null;
    await activity.refresh();
  }
}
function start(value: NonNullable<typeof action.value>) {
  form.statement = 'participation' in value ? value.participation.personStatement ?? '' : '';
  form.disagreement = 'participation' in value && value.participation.disagreement;
  action.value = value;
}
async function remove(row: Activity) {
  if (await withdraw.run({ expressionId: row.id }, { expectedVersion: row.version })) await activity.refresh();
}
</script>

<template>
  <section class="space-y-4">
    <h2>{{ t(key + 'title') }}</h2>
    <HuvelaRegion :query="activity">
      <template #default="{ data: history }">
        <HuvelaRegion
          :query="offers"
          :empty="{ icon: 'i-lucide-door-open', title: t(key + 'empty') }"
        >
          <template #default="{ data }">
            <UCard
              v-for="offer in data"
              :key="offer.id"
              class="mb-3"
            >
              <h3>{{ offer.title }}</h3>
              <p>{{ offer.description }}</p>
              <p>{{ t(key + 'closes', { date: format.date(offer.closesOn) }) }}</p>
              <p>{{ t(`${key}release_policy.${offer.release}`) }}</p>
              <UButton
                v-if="!history.expressions.some((row) => row.opportunityId === offer.id)"
                class="min-h-16"
                :label="t(key + 'express')"
                @click="start({ offer })"
              />
            </UCard>
          </template>
        </HuvelaRegion>
        <UCard
          v-for="row in history.expressions"
          :key="row.id"
          class="mt-3"
        >
          <h3>{{ row.title }}</h3>
          <p>{{ t(`${key}interest.${row.state}`) }}</p>
          <UButton
            v-if="row.state === 'submitted'"
            class="min-h-16"
            :label="t(key + 'withdraw')"
            :loading="withdraw.pending"
            @click="remove(row)"
          />
        </UCard>
        <ImansFormError
          v-if="withdraw.message"
          :message="withdraw.message"
        />
        <UCard
          v-for="participation in history.participations"
          :key="participation.id"
          class="mt-3"
        >
          <h3>{{ participation.title }}</h3>
          <p>{{ t(`${key}participation_state.${participation.state}`) }}</p>
          <p v-if="participation.hostStatement">
            {{ participation.hostStatement }}
          </p>
          <UButton
            v-if="participation.state === 'active'"
            class="min-h-16"
            :label="t(key + 'confirm_completion')"
            @click="start({ participation })"
          />
        </UCard>
      </template>
    </HuvelaRegion>
    <ImansFormSlideover
      v-model:open="open"
      :title="actionLabel"
      form-id="my-opportunity-action"
      :submit-label="actionLabel"
      :loading="express.pending || complete.pending"
    >
      <UForm
        id="my-opportunity-action"
        :schema="schema"
        :state="form"
        class="space-y-4"
        @submit="submit"
      >
        <p v-if="action && 'offer' in action">
          {{ t(`${key}release_policy.${action.offer.release}`) }}
        </p>
        <UFormField
          name="statement"
          :label="t(key + (isCompletion ? 'statement' : 'note'))"
          :required="isCompletion"
        >
          <UTextarea
            v-model="form.statement"
            class="w-full"
          />
        </UFormField>
        <UCheckbox
          v-if="isCompletion"
          v-model="form.disagreement"
          :label="t(key + 'disagree')"
        />
        <ImansFormError
          v-if="express.message || complete.message"
          :message="express.message || complete.message"
        />
      </UForm>
    </ImansFormSlideover>
  </section>
</template>
