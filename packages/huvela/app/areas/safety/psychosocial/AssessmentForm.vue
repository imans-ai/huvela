<script setup lang="ts">
import { useHuvelaCommand } from '../../../kernel/screens';
import { StructurePicker } from '../../../kernel/structure';
import { psychosocialCopy as key, psychosocialUrl } from './index';

const emit = defineEmits<{ saved: [] }>();
const { t } = useI18n();
const open = ref(false);
const title = ref('');
const kind = ref<'establishment' | 'unit' | 'exposure_group'>('establishment');
const id = ref('');
const professionalId = ref('');
const method = ref<'qualitative' | 'survey'>('qualitative');
const source = ref('');
const invalid = ref(false);
const create = useHuvelaCommand<Record<string, unknown>, { id: string }>('POST', psychosocialUrl);
watch(kind, () => {
  id.value = '';
});

async function submit() {
  invalid.value = false;
  let template: unknown;
  if (method.value === 'survey') {
    try {
      template = JSON.parse(source.value);
    }
    catch {
      invalid.value = true;
      return;
    }
  }
  const saved = await create.run({ title: title.value, scope: { kind: kind.value, id: id.value }, professionalId: professionalId.value, method: method.value, ...(template === undefined ? {} : { template }) });
  if (!saved) return;
  title.value = '';
  source.value = '';
  open.value = false;
  emit('saved');
}
</script>

<template>
  <UButton
    :label="t(`${key}.plan`)"
    @click="open = true"
  />
  <ImansFormSlideover
    v-model:open="open"
    form-id="huvela-psychosocial-plan"
    :title="t(`${key}.plan`)"
    :submit-label="t(`${key}.save`)"
    :loading="create.pending"
  >
    <form
      id="huvela-psychosocial-plan"
      class="grid gap-4"
      @submit.prevent="submit"
    >
      <UFormField :label="t(`${key}.name`)">
        <UInput
          v-model="title"
          required
          class="w-full"
        />
      </UFormField>
      <UFormField :label="t(`${key}.scope`)">
        <USelect
          v-model="kind"
          :items="(['establishment', 'unit', 'exposure_group'] as const).map((value) => ({ value, label: t(`${key}.scopes.${value}`) }))"
          class="w-full"
        />
      </UFormField>
      <StructurePicker
        v-if="kind === 'establishment'"
        :model-value="id"
        kind="establishment"
        name="establishment"
        :label="t(`${key}.scopes.establishment`)"
        @update:model-value="id = $event ?? ''"
      />
      <UFormField
        v-else
        :label="t(`${key}.scopeRef`)"
      >
        <UInput
          v-model="id"
          required
          class="w-full"
        />
      </UFormField>
      <UFormField :label="t(`${key}.professionalRef`)">
        <UInput
          v-model="professionalId"
          required
          class="w-full"
        />
      </UFormField>
      <UFormField :label="t(`${key}.method`)">
        <USelect
          v-model="method"
          :items="(['qualitative', 'survey'] as const).map((value) => ({ value, label: t(`${key}.methods.${value}`) }))"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="method === 'survey'"
        :label="t(`${key}.template`)"
        :description="t(`${key}.templateHelp`)"
      >
        <UTextarea
          v-model="source"
          required
          class="w-full"
        />
      </UFormField>
      <p
        v-if="invalid || create.message"
        role="alert"
      >
        {{ invalid ? t(`${key}.invalidJson`) : create.message }}
      </p>
    </form>
  </ImansFormSlideover>
</template>
