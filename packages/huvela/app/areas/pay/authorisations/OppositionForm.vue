<script setup lang="ts">
/**
 * Records an Opposition Record to a collective clause's contribution, or its later withdrawal, in a
 * slideover: one step, no approval. An opposition stops the clause's deductions from the day it was
 * received; a withdrawal is a second record and charges nothing back. Who opposes is `protected`:
 * only a viewer whose rule covers it reads the list.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { useAgreements } from '../../../kernel/rules';
import { PersonPicker } from '../../people';
import { showRowFailure } from '../adjustments/failure';
import ClauseVersionSelect from './ClauseVersionSelect.vue';
import { useRecordOpposition, useWithdrawOpposition } from './queries';
import { OPPOSITION_CHANNELS, type OppositionChannel, type OppositionView } from './types';

const props = defineProps<{ mode: 'record' | 'withdraw'; opposition?: OppositionView | null }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const record = useRecordOpposition();
const withdraw = useWithdrawOpposition(() => props.opposition?.id ?? '');
const pending = computed(() => record.pending || withdraw.pending);

const schema = z.object({
  relationshipId: z.string(),
  agreementId: z.string(),
  receivedOn: z.string().min(1),
  channel: z.enum(OPPOSITION_CHANNELS),
  note: z.string().max(2000),
});
const initial = () => ({ relationshipId: '', agreementId: '', receivedOn: '', channel: 'letter' as OppositionChannel, note: '' });
const form = useImansForm(schema, initial());
const personId = ref<string | null>(null);
const clauseVersionId = ref<string | undefined>(undefined);

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  personId.value = null;
  clauseVersionId.value = undefined;
});

const agreements = useAgreements();
const agreementItems = computed(() => (agreements.data?.agreements ?? []).map(item => ({ value: item.id, label: item.title })));
const channelItems = computed(() => OPPOSITION_CHANNELS.map(value => ({ value, label: t(`huvela.pay.authorisations.channels.${value}`) })));

watch(() => form.state.agreementId, () => {
  clauseVersionId.value = undefined;
});

function onSelect(item: { relationshipId: string } | null) {
  form.state.relationshipId = item?.relationshipId ?? '';
}

async function onSubmit() {
  const note = form.state.note.trim() || null;
  const saved = props.mode === 'record'
    ? await record.run({
        relationshipId: form.state.relationshipId,
        agreementId: form.state.agreementId,
        clauseVersionId: clauseVersionId.value ?? '',
        receivedOn: form.state.receivedOn,
        channel: form.state.channel,
        note,
      })
    : await withdraw.run({ oppositionId: props.opposition?.id ?? '', receivedOn: form.state.receivedOn, channel: form.state.channel, note });
  if (!saved) {
    showRowFailure(form, props.mode === 'record' ? record : withdraw, [...Object.keys(form.state), 'clauseVersionId']);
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
    :title="mode === 'record' ? t('huvela.pay.authorisations.opposition.title') : t('huvela.pay.authorisations.opposition.withdraw_title')"
    :form-id="form.id"
    :submit-label="mode === 'record' ? t('huvela.pay.authorisations.opposition.submit') : t('huvela.pay.authorisations.opposition.withdraw_submit')"
    :loading="pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ mode === 'record' ? t('huvela.pay.authorisations.opposition.intro') : t('huvela.pay.authorisations.opposition.withdraw_intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <template v-if="mode === 'record'">
        <UFormField
          name="relationshipId"
          :label="t('huvela.pay.authorisations.form.person')"
          required
        >
          <PersonPicker
            v-model="personId"
            :label="t('huvela.pay.authorisations.form.person')"
            @select="onSelect"
          />
        </UFormField>
        <UFormField
          name="agreementId"
          :label="t('huvela.pay.authorisations.form.agreement')"
          required
        >
          <USelectMenu
            v-model="form.state.agreementId"
            class="w-full"
            value-key="value"
            :items="agreementItems"
          />
        </UFormField>
        <UFormField
          name="clauseVersionId"
          :label="t('huvela.pay.authorisations.form.clause')"
          required
        >
          <ClauseVersionSelect
            v-if="form.state.agreementId"
            v-model="clauseVersionId"
            :agreement-id="form.state.agreementId"
          />
        </UFormField>
      </template>
      <div class="grid gap-4 @md:grid-cols-2">
        <UFormField
          name="receivedOn"
          :label="t('huvela.pay.authorisations.opposition.received_on')"
          required
        >
          <UInput
            v-model="form.state.receivedOn"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="channel"
          :label="t('huvela.pay.authorisations.opposition.channel')"
          required
        >
          <USelect
            v-model="form.state.channel"
            class="w-full"
            :items="channelItems"
          />
        </UFormField>
      </div>
      <UFormField
        name="note"
        :label="t('huvela.pay.authorisations.form.note')"
      >
        <UTextarea
          v-model="form.state.note"
          class="w-full"
          :rows="3"
          maxlength="2000"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
