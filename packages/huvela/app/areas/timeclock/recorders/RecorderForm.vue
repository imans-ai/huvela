<script setup lang="ts">
/**
 * Adds an external Recorder in a slideover (ADR 0040): a plant clock or a program whose files are
 * imported, at a Legal Entity and Establishment, with the classification the country's pack offers
 * there. A classification that needs a collective agreement (a REP-A in Brazil) asks for the
 * approved clause that authorises it; one that needs a registered program is not offered, since
 * none ships. The kind and classification never change afterwards.
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { StructurePicker } from '../../../kernel/structure';
import { type AddRecorderInput, type RecorderView, useAddRecorder, useRecorderOptions } from './queries';

const emit = defineEmits<{ saved: [recorder: RecorderView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const schema = z.object({
  legalEntityId: z.string().min(1),
  establishmentId: z.string(),
  kind: z.enum(['external_device', 'external_program']),
  name: z.string().trim().min(1).max(120),
  classification: z.string(),
  clause: z.string(),
  maker: z.string().max(120),
  model: z.string().max(120),
  serial: z.string().max(120),
});

interface FormState {
  legalEntityId: string;
  establishmentId: string;
  kind: 'external_device' | 'external_program';
  name: string;
  classification: string;
  clause: string;
  maker: string;
  model: string;
  serial: string;
}

const initial = (): FormState => ({ legalEntityId: '', establishmentId: '', kind: 'external_device', name: '', classification: '', clause: '', maker: '', model: '', serial: '' });
const form = useImansForm(schema, initial());
let idempotencyKey = `timeclock:${globalThis.crypto.randomUUID()}`;

watch(open, (opened) => {
  if (!opened) return;
  form.reset(initial());
  idempotencyKey = `timeclock:${globalThis.crypto.randomUUID()}`;
});

const options = useRecorderOptions(() => ({ legalEntityId: form.state.legalEntityId, establishmentId: form.state.establishmentId }));
const offered = computed(() => (form.state.legalEntityId ? options.data?.classifications ?? [] : [])
  .filter(item => !item.needsBacking || item.backing === 'collective_agreement'));
const classificationItems = computed(() => offered.value.map(item => ({ value: item.code, label: t(item.labelKey) })));
const chosen = computed(() => offered.value.find(item => item.code === form.state.classification) ?? null);
const needsClause = computed(() => chosen.value?.backing === 'collective_agreement');
const clauseItems = computed(() => (options.data?.agreementClauses ?? []).map(item => ({
  value: `${item.agreementId}|${item.clauseId}`,
  label: `${item.agreementTitle} · ${item.clauseLabel}`,
})));
const kindItems = computed(() => (['external_device', 'external_program'] as const).map(kind => ({ value: kind, label: t(`huvela.timeclock.recorders.kinds.${kind}`) })));

const add = useAddRecorder();

function inputOf(state: FormState): AddRecorderInput {
  const [agreementId, clauseId] = state.clause.split('|');
  const text = (value: string) => value.trim() || null;
  const identity = { maker: text(state.maker), model: text(state.model), serial: text(state.serial), program: null };
  return {
    legalEntityId: state.legalEntityId,
    establishmentId: state.establishmentId || null,
    kind: state.kind,
    name: state.name.trim(),
    classification: state.classification || null,
    externalIdentity: identity.maker || identity.model || identity.serial ? identity : null,
    backing: needsClause.value && agreementId && clauseId ? { agreementId, clauseId } : null,
  };
}

async function onSubmit() {
  const saved = await add.run(inputOf(form.state), { idempotencyKey });
  if (!saved) {
    form.clearErrors();
    const known = ['legalEntityId', 'establishmentId', 'kind', 'name', 'classification'];
    const fields = add.fields.map(field => (field === 'backing' ? 'clause' : field)).filter(field => known.includes(field) || field === 'clause');
    if (fields.length > 0) form.setServerErrors(Object.fromEntries(fields.map(field => [field, add.message ?? ''])));
    else form.formError.value = add.message ?? '';
    return;
  }
  form.markSaved();
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.timeclock.recorders.form.title')"
    :form-id="form.id"
    :submit-label="t('huvela.timeclock.recorders.form.submit')"
    :loading="add.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.timeclock.recorders.form.intro') }}
    </template>
    <UForm
      :id="form.id"
      :ref="form.id"
      :schema="form.schema"
      :state="form.state"
      class="flex flex-col gap-4"
      @submit="onSubmit"
    >
      <StructurePicker
        v-model="form.state.legalEntityId"
        kind="legal_entity"
        name="legalEntityId"
        :label="t('huvela.timeclock.recorders.form.legal_entity')"
        required
      />
      <StructurePicker
        v-model="form.state.establishmentId"
        kind="establishment"
        name="establishmentId"
        :label="t('huvela.timeclock.recorders.form.establishment')"
        :legal-entity-id="form.state.legalEntityId || null"
        :none-label="t('huvela.timeclock.recorders.form.no_establishment')"
      />
      <UFormField
        name="kind"
        :label="t('huvela.timeclock.recorders.form.kind')"
        required
      >
        <USelect
          v-model="form.state.kind"
          class="w-full"
          :items="kindItems"
        />
      </UFormField>
      <UFormField
        name="name"
        :label="t('huvela.timeclock.recorders.fields.name')"
        :description="t('huvela.timeclock.recorders.form.name_help')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="classificationItems.length > 0"
        name="classification"
        :label="t('huvela.timeclock.recorders.fields.classification')"
        :description="t('huvela.timeclock.recorders.form.classification_help')"
        required
      >
        <USelect
          v-model="form.state.classification"
          class="w-full"
          :items="classificationItems"
        />
      </UFormField>
      <UFormField
        v-if="needsClause"
        name="clause"
        :label="t('huvela.timeclock.recorders.form.clause')"
        :description="clauseItems.length > 0 ? t('huvela.timeclock.recorders.form.clause_help') : t('huvela.timeclock.recorders.form.no_clause')"
        required
      >
        <USelect
          v-model="form.state.clause"
          class="w-full"
          :items="clauseItems"
          :disabled="clauseItems.length === 0"
        />
      </UFormField>
      <UFormField
        name="maker"
        :label="t('huvela.timeclock.recorders.form.maker')"
        :hint="t('huvela.timeclock.recorders.form.optional')"
      >
        <UInput
          v-model="form.state.maker"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="model"
        :label="t('huvela.timeclock.recorders.form.model')"
        :hint="t('huvela.timeclock.recorders.form.optional')"
      >
        <UInput
          v-model="form.state.model"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="serial"
        :label="t('huvela.timeclock.recorders.form.serial')"
        :description="t('huvela.timeclock.recorders.form.serial_help')"
        :hint="t('huvela.timeclock.recorders.form.optional')"
      >
        <UInput
          v-model="form.state.serial"
          class="w-full"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
