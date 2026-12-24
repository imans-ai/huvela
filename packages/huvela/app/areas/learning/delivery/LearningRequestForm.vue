<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { z } from 'zod';
import { useAccess } from '../../../kernel/access';
import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { PersonPicker } from '../../people';

const { t } = useI18n();
const access = useAccess();
const props = defineProps<{ team?: boolean }>();
const open = ref(false);
const person = ref<string | null>(null);
const sent = ref(false);
let key = '';
const initial = () => ({ relationshipId: '', title: '', provider: '', from: '', to: '', minutes: 60, currency: '', amount: '0', workingHours: false, justification: '' });
const form = reactive(initial());
const schema = z.object({ relationshipId: z.uuid(), title: z.string().trim().min(1).max(150), provider: z.string().trim().min(1).max(150),
  from: z.iso.date(), to: z.iso.date(), minutes: z.number().int().positive(), currency: z.string().regex(/^[A-Z]{3}$/),
  amount: z.string().regex(/^\d{1,14}(\.\d{1,4})?$/), justification: z.string().trim().min(1).max(1000) });
const relationships = useHuvelaQuery<{ id: string; start: string }[]>('/api/huvela/ui/learning/my-relationships');
const choices = computed(() => (relationships.data ?? []).map(({ id, start }) => ({ label: t('huvela.learning.delivery.relationship_since', { date: start }), value: id })));
const save = useHuvelaCommand('POST', '/api/huvela/ui/learning/requests');
function begin() {
  key = crypto.randomUUID();
  Object.assign(form, initial());
  person.value = null;
  sent.value = false;
  open.value = true;
}
async function submit() {
  const { title, provider, from, to, minutes, ...details } = form;
  const result = await save.run({ ...details, lens: props.team ? 'team' : 'self', course: { kind: 'external', title, provider, from, to, minutes } }, { idempotencyKey: key });
  if (!result) return;
  sent.value = true;
  open.value = false;
}
</script>

<template>
  <div
    v-if="access.mayOpen('huvela.learning.request')"
    class="space-y-2"
  >
    <UButton
      class="min-h-16"
      :label="t('huvela.learning.delivery.request')"
      @click="begin"
    />
    <p
      v-if="sent"
      role="status"
    >
      {{ t('huvela.learning.delivery.states.pending') }}
    </p>
    <ImansFormSlideover
      v-model:open="open"
      :title="t('huvela.learning.delivery.request')"
      form-id="learning-request-form"
      :submit-label="t('huvela.learning.delivery.request')"
      :loading="save.pending"
    >
      <UForm
        id="learning-request-form"
        :state="form"
        :schema="schema"
        class="space-y-4"
        @submit="submit"
      >
        <UFormField
          name="relationshipId"
          :label="t('huvela.learning.delivery.worker')"
          required
        >
          <PersonPicker
            v-if="team"
            v-model="person"
            :label="t('huvela.learning.delivery.worker')"
            @select="form.relationshipId = $event?.relationshipId ?? ''"
          />
          <USelect
            v-else
            v-model="form.relationshipId"
            :items="choices"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="title"
          :label="t('huvela.learning.delivery.course')"
          required
        >
          <UInput v-model="form.title" />
        </UFormField>
        <UFormField
          name="provider"
          :label="t('huvela.learning.delivery.provider')"
          required
        >
          <UInput v-model="form.provider" />
        </UFormField>
        <UFormField
          name="from"
          :label="t('huvela.learning.delivery.from')"
          required
        >
          <UInput
            v-model="form.from"
            type="date"
          />
        </UFormField>
        <UFormField
          name="to"
          :label="t('huvela.learning.delivery.to')"
          required
        >
          <UInput
            v-model="form.to"
            type="date"
          />
        </UFormField>
        <UFormField
          name="minutes"
          :label="t('huvela.learning.delivery.minutes')"
          required
        >
          <UInputNumber
            v-model="form.minutes"
            :min="1"
          />
        </UFormField>
        <UFormField
          name="amount"
          :label="t('huvela.learning.delivery.amount')"
          required
        >
          <UInput
            v-model="form.amount"
            inputmode="decimal"
          />
        </UFormField>
        <UFormField
          name="currency"
          :label="t('huvela.learning.delivery.currency')"
          required
        >
          <UInput
            v-model="form.currency"
            maxlength="3"
          />
        </UFormField>
        <USwitch
          v-model="form.workingHours"
          :label="t('huvela.learning.delivery.working_hours')"
        />
        <UFormField
          name="justification"
          :label="t('huvela.learning.delivery.reason')"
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
  </div>
</template>
