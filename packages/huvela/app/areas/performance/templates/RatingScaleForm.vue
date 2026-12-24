<script setup lang="ts">
/**
 * Publishes a Rating Scale version: a family code, a name and two to seven labels, lowest first,
 * each with the score (0 to 100) from which it applies; the first starts at
 * 0. A family that already has a version gets the next one, and the author says whether results on
 * it may be compared with the previous one. Versions never change once published.
 *
 * @example
 * <RatingScaleForm v-model:open="open" @published="scales.refresh()" />
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { useTemplateCommands } from './queries';

const emit = defineEmits<{ published: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const commands = useTemplateCommands();

const MIN_LABELS = 2;
const MAX_LABELS = 7;

interface ScaleState {
  family: string;
  name: string;
  comparableWithPrevious: boolean;
  labels: { name: string; from: number }[];
}

const schema = z.object({
  family: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, 'family'),
  name: z.string().trim().min(1).max(200),
  comparableWithPrevious: z.boolean(),
  labels: z.array(z.object({ name: z.string().trim().min(1).max(200), from: z.number().min(0).max(100) })).min(MIN_LABELS).max(MAX_LABELS),
}).refine(value => value.labels[0]?.from === 0, { path: ['labels'], message: 'first_from_zero' })
  .refine(value => value.labels.every((label, index) => index === 0 || label.from > value.labels[index - 1]!.from), { path: ['labels'], message: 'ascending' });

const initial = (): ScaleState => ({ family: '', name: '', comparableWithPrevious: false, labels: [{ name: '', from: 0 }, { name: '', from: 50 }, { name: '', from: 80 }] });
const form = useImansForm(schema, initial());
const idempotencyKey = computed(() => `performance-scale-${form.id}`);

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

/** A label's code from its name: lower case ASCII words joined by underscores. */
function codeOf(name: string, index: number): string {
  const slug = name.normalize('NFD').replace(/[\u0300-\u036F]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36);
  return /^[a-z]/.test(slug) ? slug : `label_${index + 1}`;
}

function addLabel(): void {
  const last = form.state.labels.at(-1)?.from ?? 0;
  form.state.labels.push({ name: '', from: Math.min(100, last + 10) });
}

function removeLabel(index: number): void {
  form.state.labels.splice(index, 1);
}

async function onSubmit(): Promise<void> {
  const published = await commands.publishScale.run({
    family: form.state.family,
    name: { [locale.value]: form.state.name.trim() },
    comparableWithPrevious: form.state.comparableWithPrevious,
    labels: form.state.labels.map((label, index) => ({ code: codeOf(label.name, index), name: { [locale.value]: label.name.trim() }, from: String(label.from) })),
  }, { idempotencyKey: idempotencyKey.value });
  if (!published) {
    form.formError.value = commands.publishScale.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('published');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.performance.scales.new_title')"
    :form-id="form.id"
    :submit-label="t('huvela.performance.scales.publish')"
    :loading="commands.publishScale.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.performance.scales.new_intro') }}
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
        name="name"
        :label="t('huvela.performance.scales.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="family"
        :label="t('huvela.performance.scales.family')"
        :description="t('huvela.performance.scales.family_help')"
        required
      >
        <UInput
          v-model="form.state.family"
          class="w-full"
        />
      </UFormField>
      <fieldset class="flex flex-col gap-3">
        <legend class="mb-2 text-sm font-medium text-highlighted">
          {{ t('huvela.performance.scales.labels') }}
        </legend>
        <p class="text-sm text-muted">
          {{ t('huvela.performance.scales.labels_help') }}
        </p>
        <div
          v-for="(label, index) in form.state.labels"
          :key="index"
          class="grid grid-cols-1 gap-2 rounded-md border border-default p-3 @md:grid-cols-[1fr_8rem_auto] @md:items-end"
        >
          <UFormField
            :name="`labels.${index}.name`"
            :label="t('huvela.performance.scales.label_name', { index: index + 1 })"
            required
          >
            <UInput
              v-model="label.name"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :name="`labels.${index}.from`"
            :label="t('huvela.performance.scales.label_from')"
          >
            <UInputNumber
              v-model="label.from"
              :min="0"
              :max="100"
              :disabled="index === 0"
              class="w-full"
            />
          </UFormField>
          <ImansIconButton
            icon="i-lucide-trash-2"
            :label="t('huvela.performance.scales.remove_label', { index: index + 1 })"
            :disabled="form.state.labels.length <= MIN_LABELS"
            @click="removeLabel(index)"
          />
        </div>
        <UButton
          class="self-start"
          color="neutral"
          variant="outline"
          icon="i-lucide-plus"
          :label="t('huvela.performance.scales.add_label')"
          :disabled="form.state.labels.length >= MAX_LABELS"
          @click="addLabel"
        />
      </fieldset>
      <UFormField name="comparableWithPrevious">
        <UCheckbox
          v-model="form.state.comparableWithPrevious"
          :label="t('huvela.performance.scales.comparable')"
          :description="t('huvela.performance.scales.comparable_help')"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
