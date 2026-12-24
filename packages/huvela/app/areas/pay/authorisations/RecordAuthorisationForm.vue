<script setup lang="ts">
/**
 * Records the legal basis of a deduction, in a slideover: the person, the basis, and what that
 * basis needs (the Document that evidences it, the agreement's clause, the case or contract number,
 * the limit the worker agreed to), and the days it is valid. The server refuses a deduction without
 * a basis and names every missing piece on its field; the form asks only for what the chosen basis
 * needs.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { percentToFraction, useAgreements } from '../../../kernel/rules';
import { PersonPicker } from '../../people';
import { showRowFailure } from '../adjustments/failure';
import ClauseVersionSelect from './ClauseVersionSelect.vue';
import EvidenceDocumentSelect from './EvidenceDocumentSelect.vue';
import { useRecordAuthorisation } from './queries';
import { BASES, BASIS_NEEDS, type Basis, LIMIT_KINDS, type LimitKind } from './types';

const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const command = useRecordAuthorisation();

const schema = z.object({
  relationshipId: z.string().min(1),
  basis: z.enum(BASES),
  reference: z.string().max(200),
  agreementId: z.string(),
  limitKind: z.enum(LIMIT_KINDS),
  limitAmount: z.string().max(24),
  limitPercent: z.string().max(24),
  validFrom: z.string().min(1),
  validUntil: z.string(),
  note: z.string().max(2000),
});
const initial = () => ({
  relationshipId: '',
  basis: 'court_order' as Basis,
  reference: '',
  agreementId: '',
  limitKind: 'none' as LimitKind,
  limitAmount: '',
  limitPercent: '',
  validFrom: '',
  validUntil: '',
  note: '',
});
const form = useImansForm(schema, initial());
const personId = ref<string | null>(null);
const evidenceDocumentId = ref<string | undefined>(undefined);
const clauseVersionId = ref<string | undefined>(undefined);

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  personId.value = null;
  evidenceDocumentId.value = undefined;
  clauseVersionId.value = undefined;
});

const needs = computed(() => BASIS_NEEDS[form.state.basis]);
const basisItems = computed(() => BASES.map(value => ({ value, label: t(`huvela.pay.authorisations.bases.${value}`), description: t(`huvela.pay.authorisations.basis_help.${value}`) })));
const limitItems = computed(() => LIMIT_KINDS.map(value => ({ value, label: t(`huvela.pay.authorisations.limits.${value}`) })));
const agreements = useAgreements();
const agreementItems = computed(() => (agreements.data?.agreements ?? []).map(item => ({ value: item.id, label: item.title })));

watch(() => form.state.agreementId, () => {
  clauseVersionId.value = undefined;
});

function onSelect(item: { relationshipId: string } | null) {
  form.state.relationshipId = item?.relationshipId ?? '';
  evidenceDocumentId.value = undefined;
}

const decimal = (value: string) => value.trim().replace(',', '.');

async function onSubmit() {
  const rule = needs.value;
  const clause = rule.evidence === 'clause';
  const saved = await command.run({
    relationshipId: form.state.relationshipId,
    basis: form.state.basis,
    evidenceDocumentId: rule.evidence === 'document' ? evidenceDocumentId.value ?? null : null,
    agreementId: clause ? form.state.agreementId || null : null,
    clauseVersionId: clause ? clauseVersionId.value ?? null : null,
    reference: rule.reference ? form.state.reference.trim() || null : null,
    limitKind: form.state.limitKind,
    limitAmount: form.state.limitKind === 'amount' ? decimal(form.state.limitAmount) || null : null,
    limitRate: form.state.limitKind === 'rate' ? percentToFraction(form.state.limitPercent) ?? (decimal(form.state.limitPercent) || null) : null,
    validFrom: form.state.validFrom,
    validUntil: form.state.validUntil || null,
    note: form.state.note.trim() || null,
  });
  if (!saved) {
    showRowFailure(form, command, [...Object.keys(form.state), 'evidenceDocumentId', 'clauseVersionId', 'limitRate']);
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
    :title="t('huvela.pay.authorisations.form.title')"
    :form-id="form.id"
    :submit-label="t('huvela.pay.authorisations.form.submit')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.pay.authorisations.form.intro') }}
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
        name="basis"
        :label="t('huvela.pay.authorisations.form.basis')"
        required
      >
        <USelect
          v-model="form.state.basis"
          class="w-full"
          :items="basisItems"
        />
      </UFormField>
      <UFormField
        v-if="needs.evidence === 'document'"
        name="evidenceDocumentId"
        :label="t('huvela.pay.authorisations.form.evidence')"
        :description="t('huvela.pay.authorisations.form.evidence_help')"
        required
      >
        <EvidenceDocumentSelect
          v-if="personId"
          v-model="evidenceDocumentId"
          :person-id="personId"
        />
        <p
          v-else
          class="text-sm text-muted"
        >
          {{ t('huvela.pay.authorisations.form.person_first') }}
        </p>
      </UFormField>
      <template v-if="needs.evidence === 'clause'">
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
      <UFormField
        v-if="needs.reference"
        name="reference"
        :label="t('huvela.pay.authorisations.form.reference')"
        :description="t('huvela.pay.authorisations.form.reference_help')"
        required
      >
        <UInput
          v-model="form.state.reference"
          class="w-full"
          maxlength="200"
        />
      </UFormField>
      <UFormField
        name="limitKind"
        :label="t('huvela.pay.authorisations.form.limit')"
        :description="needs.limit ? t('huvela.pay.authorisations.form.limit_required') : undefined"
        :required="needs.limit"
      >
        <USelect
          v-model="form.state.limitKind"
          class="w-full"
          :items="limitItems"
        />
      </UFormField>
      <UFormField
        v-if="form.state.limitKind === 'amount'"
        name="limitAmount"
        :label="t('huvela.pay.authorisations.form.limit_amount')"
        required
      >
        <UInput
          v-model="form.state.limitAmount"
          class="w-full"
          inputmode="decimal"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        v-if="form.state.limitKind === 'rate'"
        name="limitRate"
        :label="t('huvela.pay.authorisations.form.limit_percent')"
        required
      >
        <UInput
          v-model="form.state.limitPercent"
          class="w-full"
          inputmode="decimal"
          autocomplete="off"
        />
      </UFormField>
      <div class="grid gap-4 @md:grid-cols-2">
        <UFormField
          name="validFrom"
          :label="t('huvela.pay.authorisations.form.valid_from')"
          required
        >
          <UInput
            v-model="form.state.validFrom"
            type="date"
            class="w-full"
          />
        </UFormField>
        <UFormField
          name="validUntil"
          :label="t('huvela.pay.authorisations.form.valid_until')"
        >
          <UInput
            v-model="form.state.validUntil"
            type="date"
            class="w-full"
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
