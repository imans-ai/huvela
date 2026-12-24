<script setup lang="ts">
/**
 * Decides a payment account request, in a slideover (four eyes). Approving needs a note of how the
 * account was verified with the worker (a call to a number on file, a proof of holding it);
 * refusing needs the reason the worker will read. The server refuses the worker and the requester,
 * and anyone who does not hold the case's step.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useTimeFormat } from '../../../kernel/time';
import { showRowFailure } from '../adjustments/failure';
import { useDecideAccountChange } from './queries';
import type { AccountRequestView } from './types';

const props = defineProps<{ request: AccountRequestView | null }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const format = useTimeFormat();
const command = useDecideAccountChange(() => props.request?.id ?? '');

const OUTCOMES = ['approved', 'rejected'] as const;
const schema = z.object({ outcome: z.enum(OUTCOMES), verificationNote: z.string().max(1000), comment: z.string().max(1000) });
const initial = () => ({ outcome: 'approved' as (typeof OUTCOMES)[number], verificationNote: '', comment: '' });
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const outcomeItems = computed(() => OUTCOMES.map(value => ({ value, label: t(`huvela.pay.accounts.decide.outcomes.${value}`) })));

async function onSubmit() {
  const request = props.request;
  if (!request) return;
  const approving = form.state.outcome === 'approved';
  const saved = await command.run({
    requestId: request.id,
    outcome: form.state.outcome,
    verificationNote: approving ? form.state.verificationNote.trim() || null : null,
    comment: approving ? null : form.state.comment.trim() || null,
  }, { expectedVersion: request.version });
  if (!saved) {
    showRowFailure(form, command, Object.keys(form.state));
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.pay.accounts.decide.title')"
    :form-id="form.id"
    :submit-label="form.state.outcome === 'approved' ? t('huvela.pay.accounts.decide.approve') : t('huvela.pay.accounts.decide.refuse')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      <dl
        v-if="request"
        class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm"
      >
        <dt class="text-muted">
          {{ t('huvela.pay.accounts.list.person') }}
        </dt>
        <dd>{{ request.personName ?? '—' }}</dd>
        <dt class="text-muted">
          {{ t('huvela.pay.accounts.list.account') }}
        </dt>
        <dd>{{ request.masked ?? '—' }}</dd>
        <dt class="text-muted">
          {{ t('huvela.pay.accounts.list.effective_from') }}
        </dt>
        <dd>{{ format.date(request.effectiveFrom) }}</dd>
        <dt class="text-muted">
          {{ t('huvela.pay.accounts.list.asked') }}
        </dt>
        <dd>{{ request.onBehalf ? t('huvela.pay.accounts.list.on_behalf') : t('huvela.pay.accounts.list.by_worker') }}</dd>
        <template v-if="request.note">
          <dt class="text-muted">
            {{ t('huvela.pay.accounts.list.note') }}
          </dt>
          <dd>{{ request.note }}</dd>
        </template>
      </dl>
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <UFormField
        name="outcome"
        :label="t('huvela.pay.accounts.decide.outcome')"
        required
      >
        <URadioGroup
          v-model="form.state.outcome"
          :items="outcomeItems"
        />
      </UFormField>
      <UFormField
        v-if="form.state.outcome === 'approved'"
        name="verificationNote"
        :label="t('huvela.pay.accounts.decide.verification')"
        :description="t('huvela.pay.accounts.decide.verification_help')"
        required
      >
        <UTextarea
          v-model="form.state.verificationNote"
          class="w-full"
          :rows="3"
          maxlength="1000"
        />
      </UFormField>
      <UFormField
        v-else
        name="comment"
        :label="t('huvela.pay.accounts.decide.comment')"
        :description="t('huvela.pay.accounts.decide.comment_help')"
        required
      >
        <UTextarea
          v-model="form.state.comment"
          class="w-full"
          :rows="3"
          maxlength="1000"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
