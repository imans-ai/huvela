<script setup lang="ts">
/**
 * Creates an Issuer the communicator speaks for: the Organization, a Legal Entity, an Establishment
 * or a unit, with the name the byline shows and whether every announcement of it passes review.
 * The server refuses an Issuer the communicator's Grants do not cover, and says so on the form.
 */
import { computed, ref, watch } from 'vue';
import { UnitPicker } from '../../org';
import { StructurePicker } from '../../../kernel/structure';
import { useAnnouncementCommands } from './queries';
import { ISSUER_KINDS, type IssuerKind, type IssuerView } from './types';

const emit = defineEmits<{ saved: [issuer: IssuerView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'intranet-issuer-form';
const formError = ref<string | null>(null);
const kind = ref<IssuerKind>('legal_entity');
const referenceId = ref('');
const unitId = ref<string | null>(null);
const name = ref('');
const reviewAll = ref(false);

watch(open, (opened) => {
  if (!opened) return;
  kind.value = 'legal_entity';
  referenceId.value = '';
  unitId.value = null;
  name.value = '';
  reviewAll.value = false;
  formError.value = null;
});

const { createIssuer } = useAnnouncementCommands();
const kindItems = computed(() => ISSUER_KINDS.map(value => ({ value, label: t(`huvela.intranet.publications.issuer_kinds.${value}`) })));

async function onSubmit() {
  const reference = kind.value === 'organization' ? null : kind.value === 'unit' ? unitId.value : referenceId.value || null;
  const saved = await createIssuer.run({ kind: kind.value, referenceId: reference, name: name.value.trim(), reviewAll: reviewAll.value });
  if (!saved) {
    formError.value = createIssuer.message ?? null;
    return;
  }
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.intranet.publications.issuer_form.title')"
    :form-id="formId"
    :submit-label="t('huvela.intranet.publications.issuer_form.create')"
    :loading="createIssuer.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.intranet.publications.issuer_form.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <ImansFormError
        v-if="formError"
        :message="formError"
      />
      <UFormField
        name="kind"
        :label="t('huvela.intranet.publications.fields.issuer_kind')"
        required
      >
        <USelect
          v-model="kind"
          class="w-full"
          :items="kindItems"
        />
      </UFormField>
      <StructurePicker
        v-if="kind === 'legal_entity' || kind === 'establishment'"
        v-model="referenceId"
        :kind="kind"
        name="referenceId"
        :label="t(`huvela.intranet.publications.issuer_kinds.${kind}`)"
        required
      />
      <UFormField
        v-if="kind === 'unit'"
        name="referenceId"
        :label="t('huvela.intranet.publications.issuer_kinds.unit')"
        required
      >
        <UnitPicker
          v-model="unitId"
          name="referenceId"
        />
      </UFormField>
      <UFormField
        name="name"
        :label="t('huvela.intranet.publications.fields.issuer_name')"
        :description="t('huvela.intranet.publications.issuer_form.name_help')"
        required
      >
        <UInput
          v-model="name"
          class="w-full"
        />
      </UFormField>
      <UCheckbox
        v-model="reviewAll"
        :label="t('huvela.intranet.publications.fields.review_all')"
        :description="t('huvela.intranet.publications.issuer_form.review_all_help')"
      />
    </form>
  </ImansFormSlideover>
</template>
