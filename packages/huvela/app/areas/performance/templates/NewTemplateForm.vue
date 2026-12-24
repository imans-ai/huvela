<script setup lang="ts">
/**
 * Starts a Review Template from a shipped preset: a name, a code, the preset and, for a rated
 * preset, the Rating Scale. The draft is created with the preset's sections in the author's
 * language; the template page then shows its problems, its preview per Relation and the publish
 * action.
 *
 * @example
 * <NewTemplateForm v-model:open="open" @created="(id) => navigateTo(`/huvela/performance/templates/${id}`)" />
 */
import { computed, watch } from 'vue';
import { z } from 'zod';
import { localized } from '../reviews/form-model';
import { PRESETS, type Preset, presetDefinition } from './presets';
import { useRatingScales, useTemplateCommands } from './queries';

const emit = defineEmits<{ created: [templateId: string] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const commands = useTemplateCommands();
const scales = useRatingScales();

interface NewTemplateState {
  name: string;
  code: string;
  preset: Preset;
  ratingScaleId: string;
}

const schema = z.object({
  name: z.string().trim().min(1).max(200),
  code: z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/, 'code'),
  preset: z.enum(PRESETS),
  ratingScaleId: z.string(),
}).refine(value => value.preset === 'development' || value.preset === 'leadership_360' || value.ratingScaleId !== '', { path: ['ratingScaleId'], message: 'required' });

const initial = (): NewTemplateState => ({ name: '', code: '', preset: 'annual_180', ratingScaleId: '' });
const form = useImansForm(schema, initial());
const idempotencyKey = computed(() => `performance-template-${form.id}`);

watch(open, (opened) => {
  if (opened) form.reset(initial());
});

const presetItems = computed(() => PRESETS.map(value => ({ value, label: t(`huvela.performance.templates.presets.${value}`) })));
const scaleItems = computed(() => (scales.data ?? []).filter(scale => scale.latest).map(scale => ({ value: scale.id, label: localized(scale.name, locale.value) })));

async function onSubmit(): Promise<void> {
  const definition = presetDefinition(form.state.preset, {
    locale: locale.value,
    ratingScaleId: form.state.ratingScaleId === '' ? null : form.state.ratingScaleId,
    copy: {
      results: t('huvela.performance.templates.preset_copy.results'),
      delivery: t('huvela.performance.templates.preset_copy.delivery'),
      quality: t('huvela.performance.templates.preset_copy.quality'),
      highlights: t('huvela.performance.templates.preset_copy.highlights'),
      competencies: t('huvela.performance.templates.preset_copy.competencies'),
      overall: t('huvela.performance.templates.preset_copy.overall'),
      points: [1, 2, 3, 4, 5].map(point => t(`huvela.performance.templates.preset_copy.points.p${point}`)),
    },
  });
  const created = await commands.create.run({ code: form.state.code, name: { [locale.value]: form.state.name.trim() }, definition }, { idempotencyKey: idempotencyKey.value });
  if (!created) {
    form.formError.value = commands.create.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('created', created.id);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.performance.templates.new_title')"
    :form-id="form.id"
    :submit-label="t('huvela.performance.templates.create')"
    :loading="commands.create.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.performance.templates.new_intro') }}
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
        :label="t('huvela.performance.templates.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="code"
        :label="t('huvela.performance.templates.code')"
        :description="t('huvela.performance.templates.code_help')"
        required
      >
        <UInput
          v-model="form.state.code"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="preset"
        :label="t('huvela.performance.templates.preset')"
        :description="t(`huvela.performance.templates.preset_help.${form.state.preset}`)"
        required
      >
        <USelect
          v-model="form.state.preset"
          class="w-full"
          :items="presetItems"
        />
      </UFormField>
      <UFormField
        v-if="form.state.preset !== 'development' && form.state.preset !== 'leadership_360'"
        name="ratingScaleId"
        :label="t('huvela.performance.templates.rating_scale')"
        required
      >
        <USelect
          v-model="form.state.ratingScaleId"
          class="w-full"
          :items="scaleItems"
          :placeholder="t('huvela.performance.conclusion.choose')"
        />
      </UFormField>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
