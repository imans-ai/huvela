<script setup lang="ts">
/**
 * The questions of a Desk Service's form (text and choice items): a text area for a text item,
 * radio buttons for one choice, check boxes for several, each with its label always shown and its
 * help below. The page owns the `<form>` and its submit; this renders the fields of `state`, which
 * it keeps keyed by item id.
 */
import { localized } from './form';
import type { FormState } from './form';
import type { FormItem } from './types';

const props = defineProps<{
  form: readonly FormItem[];
  /** Item ids the server or the page refused, marked on their field. */
  invalid?: readonly string[];
}>();
const state = defineModel<FormState>({ required: true });

const { t, locale } = useI18n();
const text = (value: FormItem['text'] | undefined) => localized(value, locale.value);
const options = (item: FormItem) => (item.options ?? []).map(option => ({ value: option.id, label: text(option.text) }));
const errorOf = (item: FormItem) => ((props.invalid ?? []).includes(item.id) ? t('huvela.services.requests.form.answer_required') : undefined);

function textValue(id: string): string {
  const value = state.value[id];
  return typeof value === 'string' ? value : '';
}

function listValue(id: string): string[] {
  const value = state.value[id];
  return Array.isArray(value) ? value : [];
}

function set(id: string, value: string | string[]) {
  state.value = { ...state.value, [id]: value };
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <UFormField
      v-for="item in form"
      :key="item.id"
      :name="`answers.${item.id}`"
      :label="text(item.text)"
      :description="item.help ? text(item.help) : undefined"
      :hint="item.required === false ? t('huvela.services.requests.form.optional') : undefined"
      :required="item.required !== false"
      :error="errorOf(item)"
    >
      <UTextarea
        v-if="item.type === 'text'"
        :model-value="textValue(item.id)"
        class="w-full"
        :rows="4"
        :maxlength="item.maxLength ?? 5000"
        autoresize
        @update:model-value="value => set(item.id, String(value ?? ''))"
      />
      <URadioGroup
        v-else-if="item.type === 'single_choice'"
        :model-value="textValue(item.id)"
        :items="options(item)"
        @update:model-value="value => set(item.id, String(value ?? ''))"
      />
      <UCheckboxGroup
        v-else
        :model-value="listValue(item.id)"
        :items="options(item)"
        @update:model-value="value => set(item.id, (value ?? []).map(String))"
      />
    </UFormField>
  </div>
</template>
