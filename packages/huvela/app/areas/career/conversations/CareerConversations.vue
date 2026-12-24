<script setup lang="ts">
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

const props = defineProps<{ relationshipId: string; managerId?: string | null }>();
const { t } = useI18n();
interface Conversation { id: string; date: string; version: number; summary?: string | null; privateNote: string | null; canEdit: boolean; canAcknowledge: boolean; acknowledgedOn?: string | null; state: string }
const query = useHuvelaQuery<Conversation[]>('/api/huvela/ui/career/conversations', { query: () => ({ relationshipId: props.relationshipId }) });
const plan = useHuvelaCommand<{ relationshipId: string; counterpartId: string; role: 'manager'; date: string }, unknown>('POST', '/api/huvela/ui/career/plan');
const acknowledge = useHuvelaCommand<{ conversationId: string; comment?: string }, unknown>('POST', '/api/huvela/ui/career/acknowledge');
const record = useHuvelaCommand<{ conversationId: string; summary?: string; privateNote?: string | null }, unknown>('POST', '/api/huvela/ui/career/record');
const date = ref('');
const summaries = reactive<Record<string, string | undefined>>({});
const notes = reactive<Record<string, string | undefined>>({});
const comments = reactive<Record<string, string>>({});
async function schedule() {
  if (props.managerId && await plan.run({ relationshipId: props.relationshipId, counterpartId: props.managerId, role: 'manager', date: date.value })) {
    date.value = '';
    await query.refresh();
  }
}
async function accept(row: Conversation) {
  if (await acknowledge.run({ conversationId: row.id, comment: comments[row.id] || undefined }, { expectedVersion: row.version })) await query.refresh();
}
async function write(row: Conversation) {
  if (await record.run({ conversationId: row.id, summary: summaries[row.id] || undefined, privateNote: notes[row.id] === undefined ? undefined : notes[row.id] || null }, { expectedVersion: row.version })) {
    summaries[row.id] = undefined;
    notes[row.id] = undefined;
    await query.refresh();
  }
}
</script>

<template>
  <div class="space-y-4">
    <p>{{ t('huvela.career_conversations.promise') }}</p>
    <UForm
      v-if="managerId"
      :state="{ date }"
      class="space-y-3"
      @submit="schedule"
    >
      <UFormField :label="t('huvela.career_conversations.date')">
        <UInput
          v-model="date"
          type="date"
          required
        />
      </UFormField>
      <UButton
        class="min-h-16"
        type="submit"
        :loading="plan.pending"
        :label="t('huvela.career_conversations.plan')"
      />
    </UForm>
    <ImansFormError
      v-if="plan.message || acknowledge.message || record.message"
      :message="plan.message ?? acknowledge.message ?? record.message ?? ''"
    />
    <HuvelaRegion :query="query">
      <template #default="{ data }">
        <p v-if="!data.length">
          {{ t('huvela.career_conversations.empty') }}
        </p>
        <UCard
          v-for="row in data"
          :key="row.id"
          class="mb-3"
        >
          <h3>{{ row.date }} · {{ t(`huvela.career_conversations.states.${row.state}`) }}</h3>
          <p
            v-if="row.summary"
            class="whitespace-pre-wrap"
          >
            {{ row.summary }}
          </p>
          <p v-if="row.acknowledgedOn">
            {{ t('huvela.career_conversations.acknowledged') }}
          </p>
          <UForm
            v-if="row.canAcknowledge"
            :state="comments"
            class="space-y-2"
            @submit="accept(row)"
          >
            <UFormField :label="t('huvela.career_conversations.comment')">
              <UTextarea
                v-model="comments[row.id]"
                class="w-full"
              />
            </UFormField>
            <UButton
              class="min-h-16"
              type="submit"
              :loading="acknowledge.pending"
              :label="t('huvela.career_conversations.acknowledge')"
            />
          </UForm>
          <UForm
            v-if="row.canEdit"
            :state="{ notes, summaries }"
            class="mt-3 space-y-2"
            @submit="write(row)"
          >
            <UFormField
              v-if="row.state === 'planned'"
              :label="t('huvela.career_conversations.summary')"
            >
              <UTextarea
                v-model="summaries[row.id]"
                class="w-full"
              />
            </UFormField>
            <UFormField :label="t('huvela.career_conversations.note')">
              <UTextarea
                :model-value="notes[row.id] ?? row.privateNote ?? ''"
                class="w-full"
                @update:model-value="notes[row.id] = $event"
              />
            </UFormField>
            <UButton
              class="min-h-16"
              type="submit"
              variant="outline"
              :loading="record.pending"
              :label="t('huvela.career_profile.save')"
            />
          </UForm>
        </UCard>
      </template>
    </HuvelaRegion>
  </div>
</template>
