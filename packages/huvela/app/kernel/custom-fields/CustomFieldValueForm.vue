<script setup lang="ts">
/**
 * Sets one Custom Field value of a record, in a slideover. The input follows the field's type; an
 * effective-dated field asks from when the value holds and may record a Correction of what was
 * recorded, with its reason. Whether the viewer may write the field is decided by the server.
 */
import { computed, watch } from 'vue';
import { useCatalogOptions } from '../catalog';
import { useSetCustomFieldValue } from './queries';
import { type CustomField, type ValueEntry, labelOf, setValueInput, valueSchema, valueState } from './types';

const props = defineProps<{ entity: string; recordId: string; field: CustomField; entry: ValueEntry | null; defaultLocale: string | null }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const form = useImansForm(valueSchema, valueState(props.entry));

watch(open, (opened) => {
  if (!opened) return;
  form.reset(valueState(props.entry));
});

const title = computed(() => labelOf(props.field.labels, locale.value, props.defaultLocale, props.field.key));
const optionItems = computed(() => props.field.options
  .filter(option => option.active)
  .map(option => ({ value: option.code, label: labelOf(option.labels, locale.value, props.defaultLocale, option.code) })));
const booleanItems = computed(() => [
  { value: 'true', label: t('huvela.custom_fields.values.yes') },
  { value: 'false', label: t('huvela.custom_fields.values.no') },
]);
const catalog = useCatalogOptions(() => props.field.catalogKind ?? '');

const command = useSetCustomFieldValue();
const FIELDS = ['value', 'from', 'reason'];

async function onSubmit() {
  const saved = await command.run(setValueInput(props.entity, props.recordId, props.field, form.state));
  if (!saved) {
    const named = command.fields.filter(field => FIELDS.includes(field));
    const message = command.message ?? '';
    form.clearErrors();
    if (named.length > 0) form.setServerErrors(Object.fromEntries(named.map(field => [field, message])));
    else form.formError.value = message;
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
    :title="t('huvela.custom_fields.value_form.title', { field: title })"
    :form-id="form.id"
    :submit-label="t('huvela.custom_fields.value_form.save')"
    :loading="command.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ field.effectiveDated ? t('huvela.custom_fields.value_form.intro_dated') : t('huvela.custom_fields.value_form.intro') }}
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
        v-if="field.type === 'multi_option'"
        name="value"
        :label="title"
      >
        <USelectMenu
          v-model="form.state.codes"
          class="w-full"
          :items="optionItems"
          value-key="value"
          multiple
        />
      </UFormField>
      <UFormField
        v-else
        name="value"
        :label="title"
        :description="field.type === 'person' ? t('huvela.custom_fields.value_form.person_help') : undefined"
      >
        <USelect
          v-if="field.type === 'option'"
          v-model="form.state.value"
          class="w-full"
          :items="optionItems"
        />
        <USelect
          v-else-if="field.type === 'boolean'"
          v-model="form.state.value"
          class="w-full"
          :items="booleanItems"
        />
        <USelectMenu
          v-else-if="field.type === 'catalog'"
          v-model="form.state.value"
          class="w-full"
          :items="catalog.options.value"
          value-key="value"
        />
        <UInput
          v-else-if="field.type === 'date'"
          v-model="form.state.value"
          class="w-full"
          type="date"
        />
        <UInput
          v-else-if="field.type === 'number'"
          v-model="form.state.value"
          class="w-full"
          inputmode="decimal"
        />
        <UTextarea
          v-else-if="field.type === 'text'"
          v-model="form.state.value"
          class="w-full"
          :rows="2"
        />
        <UInput
          v-else
          v-model="form.state.value"
          class="w-full"
          autocomplete="off"
        />
      </UFormField>
      <template v-if="field.effectiveDated">
        <UFormField
          name="from"
          :label="t('huvela.custom_fields.value_form.from')"
          :description="t('huvela.custom_fields.value_form.from_help')"
        >
          <UInput
            v-model="form.state.from"
            class="w-full"
            type="date"
          />
        </UFormField>
        <USwitch
          v-model="form.state.correction"
          :label="t('huvela.custom_fields.value_form.correction')"
          :description="t('huvela.custom_fields.value_form.correction_help')"
        />
        <UFormField
          v-if="form.state.correction"
          name="reason"
          :label="t('huvela.custom_fields.value_form.reason')"
          required
        >
          <UInput
            v-model="form.state.reason"
            class="w-full"
          />
        </UFormField>
      </template>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
