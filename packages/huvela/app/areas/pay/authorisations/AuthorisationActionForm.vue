<script setup lang="ts">
/**
 * An action on one Deduction Authorisation, in a slideover: revoke it from a day with the reason
 * (its deductions stop that day), or keep the Payee its money goes to (a court order's beneficiary,
 * the bank of a consigned credit), by name and identifier. While a basis that pays a third party
 * has no Payee, its deductions are held.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { showRowFailure } from '../adjustments/failure';
import { useRevokeAuthorisation, useSavePayee } from './queries';
import type { AuthorisationView } from './types';

const props = defineProps<{ authorisation: AuthorisationView | null; mode: 'revoke' | 'payee' }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const revoke = useRevokeAuthorisation(() => props.authorisation?.id ?? '');
const payee = useSavePayee(() => props.authorisation?.id ?? '');
const pending = computed(() => revoke.pending || payee.pending);

const schema = z.object({ from: z.string(), reason: z.string().max(1000), name: z.string().max(160), identifier: z.string().max(40) });
const initial = () => ({ from: '', reason: '', name: props.authorisation?.payee?.name ?? '', identifier: props.authorisation?.payee?.identifier ?? '' });
const form = useImansForm(schema, initial());

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const basis = computed(() => (props.authorisation?.basis ? t(`huvela.pay.authorisations.bases.${props.authorisation.basis}`) : ''));

async function onSubmit() {
  const item = props.authorisation;
  if (!item) return;
  const saved = props.mode === 'revoke'
    ? await revoke.run({ authorisationId: item.id, from: form.state.from, reason: form.state.reason.trim() }, { expectedVersion: item.version })
    : await payee.run({ authorisationId: item.id, name: form.state.name.trim(), identifier: form.state.identifier.trim() || null, scheme: null, details: null }, { expectedVersion: item.version });
  if (!saved) {
    showRowFailure(form, props.mode === 'revoke' ? revoke : payee, Object.keys(form.state));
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
    :title="mode === 'revoke' ? t('huvela.pay.authorisations.revoke.title') : t('huvela.pay.authorisations.payee.title')"
    :form-id="form.id"
    :submit-label="mode === 'revoke' ? t('huvela.pay.authorisations.revoke.submit') : t('huvela.pay.authorisations.payee.submit')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ mode === 'revoke' ? t('huvela.pay.authorisations.revoke.intro', { basis }) : t('huvela.pay.authorisations.payee.intro', { basis }) }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <template v-if="mode === 'revoke'">
        <UFormField
          name="from"
          :label="t('huvela.pay.authorisations.revoke.from')"
          required
        >
          <UInput
            v-model="form.state.from"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="reason"
          :label="t('huvela.pay.authorisations.revoke.reason')"
          required
        >
          <UTextarea
            v-model="form.state.reason"
            class="w-full"
            :rows="3"
            maxlength="1000"
          />
        </UFormField>
      </template>
      <template v-else>
        <UFormField
          name="name"
          :label="t('huvela.pay.authorisations.payee.name')"
          required
        >
          <UInput
            v-model="form.state.name"
            class="w-full"
            maxlength="160"
          />
        </UFormField>
        <UFormField
          name="identifier"
          :label="t('huvela.pay.authorisations.payee.identifier')"
          :description="t('huvela.pay.authorisations.payee.identifier_help')"
        >
          <UInput
            v-model="form.state.identifier"
            class="w-full"
            maxlength="40"
          />
        </UFormField>
      </template>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
