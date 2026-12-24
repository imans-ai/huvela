<script setup lang="ts">
/**
 * Defines a Custom Field on an entity, or relabels one and adds or retires its options, in a
 * slideover on the pattern of `LegalEntityForm`. The key, type, Data Class and effective dating are
 * chosen once: values were typed and classified by them, so an existing field shows them read-only.
 * An option is retired, never removed, because old values carry its code.
 */
import { computed, watch } from 'vue';
import { useChangeCustomField, useCreateCustomField } from './queries';
import {
  type CustomField, type CustomFields, LABEL_LOCALES, changeFieldInput, emptyOption, fieldSchema, fieldState, newFieldInput, takesOptions,
} from './types';

const props = withDefaults(defineProps<{ entity: string; choices: CustomFields; field?: CustomField | null }>(), { field: null });
const emit = defineEmits<{ saved: [field: CustomField] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const editing = computed(() => props.field !== null);
const form = useImansForm(fieldSchema, fieldState(props.entity, props.field));
let idempotencyKey = `custom-fields:${globalThis.crypto.randomUUID()}`;

watch(open, (opened) => {
  if (!opened) return;
  form.reset(fieldState(props.entity, props.field));
  idempotencyKey = `custom-fields:${globalThis.crypto.randomUUID()}`;
});

/** The locale an option's label is typed in: the reader's, when it is one of the label locales. */
const optionLocale = computed(() => LABEL_LOCALES.find(item => item === locale.value.toLowerCase()) ?? LABEL_LOCALES[0]);

const typeItems = computed(() => props.choices.types.map(type => ({ value: type, label: t(`huvela.custom_fields.types.${type}`) })));
const classItems = computed(() => props.choices.dataClasses.map(dataClass => ({ value: dataClass, label: t(`huvela.access.classes.${dataClass}`) })));
const kindItems = computed(() => props.choices.catalogKinds.map(kind => ({ value: kind.key, label: t(kind.labelKey) })));

const create = useCreateCustomField();
const change = useChangeCustomField(() => props.field?.id ?? '');
const FIELDS = ['key', 'type', 'dataClass', 'labels', 'options', 'catalogKind'];

function addOption() {
  form.state.options.push(emptyOption());
}

async function onSubmit() {
  const command = props.field ? change : create;
  const saved = props.field
    ? await change.run(changeFieldInput(form.state), { expectedVersion: props.field.version })
    : await create.run(newFieldInput(form.state), { idempotencyKey });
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
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="editing ? t('huvela.custom_fields.form.edit_title') : t('huvela.custom_fields.form.create_title')"
    :form-id="form.id"
    :submit-label="t('huvela.custom_fields.form.save')"
    :loading="create.pending || change.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.custom_fields.form.intro') }}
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
        name="labels"
        :label="t('huvela.custom_fields.fields.labels')"
        :description="t('huvela.custom_fields.form.labels_help')"
        required
      >
        <div class="flex flex-col gap-2">
          <UInput
            v-for="item in LABEL_LOCALES"
            :key="item"
            v-model="form.state.labels[item]"
            class="w-full"
            :aria-label="t(`huvela.custom_fields.locales.${item.replace('-', '_')}`)"
          >
            <template #leading>
              <span class="text-xs text-muted">
                {{ item }}
              </span>
            </template>
          </UInput>
        </div>
      </UFormField>
      <UFormField
        name="key"
        :label="t('huvela.custom_fields.fields.key')"
        :description="t('huvela.custom_fields.form.key_help')"
        required
      >
        <UInput
          v-model="form.state.key"
          class="w-full"
          :disabled="editing"
          autocomplete="off"
        />
      </UFormField>
      <UFormField
        name="type"
        :label="t('huvela.custom_fields.fields.type')"
        required
      >
        <USelect
          v-model="form.state.type"
          class="w-full"
          :items="typeItems"
          :disabled="editing"
        />
      </UFormField>
      <UFormField
        name="dataClass"
        :label="t('huvela.custom_fields.fields.data_class')"
        :description="t('huvela.custom_fields.form.data_class_help')"
        required
      >
        <USelect
          v-model="form.state.dataClass"
          class="w-full"
          :items="classItems"
          :disabled="editing"
        />
      </UFormField>
      <USwitch
        v-model="form.state.effectiveDated"
        :label="t('huvela.custom_fields.fields.effective_dated')"
        :description="t('huvela.custom_fields.form.effective_dated_help')"
        :disabled="editing"
      />
      <UFormField
        v-if="form.state.type === 'catalog'"
        name="catalogKind"
        :label="t('huvela.custom_fields.fields.catalog_kind')"
        required
      >
        <USelect
          v-model="form.state.catalogKind"
          class="w-full"
          :items="kindItems"
          :disabled="editing"
        />
      </UFormField>
      <UFormField
        v-if="takesOptions(form.state.type)"
        name="options"
        :label="t('huvela.custom_fields.fields.options')"
        :description="t('huvela.custom_fields.form.options_help')"
        required
      >
        <div class="flex flex-col gap-3">
          <div
            v-for="(option, index) in form.state.options"
            :key="index"
            class="flex flex-wrap items-center gap-2"
          >
            <UInput
              v-model="option.code"
              class="w-32"
              :placeholder="t('huvela.custom_fields.form.option_code')"
              :aria-label="t('huvela.custom_fields.form.option_code')"
              :disabled="editing && index < (field?.options.length ?? 0)"
            />
            <UInput
              v-model="option.labels[optionLocale]"
              class="min-w-40 flex-1"
              :placeholder="t('huvela.custom_fields.form.option_label')"
              :aria-label="t('huvela.custom_fields.form.option_label')"
            />
            <USwitch
              v-model="option.active"
              :label="t('huvela.custom_fields.form.option_active')"
            />
          </div>
          <div>
            <UButton
              :label="t('huvela.custom_fields.form.add_option')"
              icon="i-lucide-plus"
              color="neutral"
              variant="outline"
              @click="addOption"
            />
          </div>
        </div>
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
