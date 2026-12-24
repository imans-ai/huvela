<script setup lang="ts">
/**
 * Creates or edits a Rule-bound Space: its name, what it is for, the unit whose Unit Head owns it,
 * and who belongs, as an Audience read every time someone opens the intranet. Without an Audience a
 * new Space bound to a unit addresses the unit with the units below it. Nobody joins or leaves a
 * Rule-bound Space.
 */
import { ref, watch } from 'vue';
import { type AudienceDraft, AudiencePicker, definitionOf, draftAddressesAnyone, emptyDraft } from '../../../kernel/audience';
import { UnitPicker } from '../../org';
import { useSpaceCommands } from './queries';
import type { SpaceView } from './types';

const props = withDefaults(defineProps<{ space?: SpaceView | null }>(), { space: null });
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'intranet-space-form';
const formError = ref<string | null>(null);
const name = ref('');
const description = ref('');
const unitId = ref<string | null>(null);
const byCriteria = ref(false);
const audience = ref<AudienceDraft>(emptyDraft());

watch(open, (opened) => {
  if (!opened) return;
  name.value = props.space?.name ?? '';
  description.value = props.space?.description ?? '';
  unitId.value = props.space?.boundUnit?.id ?? null;
  byCriteria.value = false;
  audience.value = emptyDraft();
  formError.value = null;
});

const commands = useSpaceCommands(() => props.space?.id ?? null);

async function onSubmit() {
  if (byCriteria.value && !draftAddressesAnyone(audience.value)) {
    formError.value = t('huvela.intranet.publications.audience.empty');
    return;
  }
  const input = {
    name: name.value.trim(),
    description: description.value.trim() || null,
    boundUnitId: unitId.value,
    ...(byCriteria.value ? { audience: definitionOf(audience.value) } : {}),
  };
  const saved = props.space
    ? await commands.save.run(input, { expectedVersion: props.space.version })
    : await commands.create.run(input);
  if (!saved) {
    formError.value = (props.space ? commands.save.message : commands.create.message) ?? null;
    return;
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="space ? t('huvela.intranet.spaces.form.edit_title') : t('huvela.intranet.spaces.form.create_title')"
    :form-id="formId"
    :submit-label="space ? t('huvela.intranet.spaces.form.save') : t('huvela.intranet.spaces.form.create')"
    :loading="commands.create.pending || commands.save.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.intranet.spaces.form.intro') }}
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
        name="name"
        :label="t('huvela.intranet.spaces.fields.name')"
        required
      >
        <UInput
          v-model="name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="description"
        :label="t('huvela.intranet.spaces.fields.description')"
      >
        <UTextarea
          v-model="description"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="boundUnitId"
        :label="t('huvela.intranet.spaces.fields.unit')"
        :description="t('huvela.intranet.spaces.form.unit_help')"
      >
        <UnitPicker
          v-model="unitId"
          name="boundUnitId"
          clearable
        />
      </UFormField>
      <UCheckbox
        v-model="byCriteria"
        :label="space ? t('huvela.intranet.spaces.form.change_audience') : t('huvela.intranet.spaces.form.by_criteria')"
        :description="t('huvela.intranet.spaces.form.audience_help')"
      />
      <AudiencePicker
        v-if="byCriteria"
        v-model="audience"
      />
    </form>
  </ImansFormSlideover>
</template>
