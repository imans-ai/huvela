<script setup lang="ts">
import { z } from 'zod';
import { useHuvelaCommand } from '../../../kernel/screens';
import type { MyBenefitOffer } from './mine';

const props = defineProps<{ relationshipId: string; planId: string; planName: string; offer: MyBenefitOffer }>();
const emit = defineEmits<{ saved: [] }>();
const { t } = useI18n();
const open = ref(false);
const formId = useId();
const state = reactive({ option: '' });
const schema = z.object({ option: z.string().min(1) });
let key = '';
const command = useHuvelaCommand<{ relationshipId: string; planId: string; option: string; quoteToken: string }, { id: string; state: 'saved' | 'pending_signature' }>('POST', '/api/huvela/ui/benefits/me/enrolment');
const waiting = ref(false);

function begin() {
  state.option = props.offer.options[0]?.code ?? '';
  key = crypto.randomUUID();
  waiting.value = false;
  open.value = true;
}

async function submit() {
  const saved = await command.run({ relationshipId: props.relationshipId, planId: props.planId, option: state.option, quoteToken: props.offer.quoteToken }, { idempotencyKey: key });
  if (saved?.state === 'pending_signature') {
    key = crypto.randomUUID();
    waiting.value = true;
  }
  if (saved?.state === 'saved') {
    open.value = false;
    emit('saved');
  }
}
</script>

<template>
  <UButton
    class="min-h-16"
    :label="t('huvela.benefits.mine.enrol')"
    @click="begin"
  />
  <ImansFormSlideover
    v-model:open="open"
    :title="planName"
    :form-id="formId"
    :submit-label="t('huvela.benefits.mine.enrol')"
    :loading="command.pending"
  >
    <UForm
      :id="formId"
      :state="state"
      :schema="schema"
      class="space-y-4"
      @submit="submit"
    >
      <UFormField
        name="option"
        :label="t('huvela.benefits.mine.option')"
        required
      >
        <USelect
          v-model="state.option"
          :items="offer.options.map(({ code, name }) => ({ value: code, label: name }))"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="command.message" />
      <UAlert
        v-if="waiting"
        :description="t('huvela.benefits.mine.signature_pending')"
      >
        <template #actions>
          <UButton
            to="/huvela/inbox"
            target="_blank"
            :label="t('huvela.benefits.mine.sign_inbox')"
          />
        </template>
      </UAlert>
    </UForm>
  </ImansFormSlideover>
</template>
