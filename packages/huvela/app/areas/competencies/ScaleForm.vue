<script setup lang="ts">
/**
 * Publishes a Proficiency Scale: a new family, or the next version of one starting from its latest
 * version. A published version never changes; the publisher says whether the new version may be
 * compared with the previous one (same meaning of the levels, reworded), which decides whether a
 * trend joins assessments made on both.
 */
import { computed, watch } from 'vue';
import { useHuvelaCommand } from '../../kernel/screens';
import { type ScaleVersion, placeFailure, scaleFormState, scaleInput, scaleSchema } from './model';

const props = withDefaults(defineProps<{
  /** The family's latest version, for its next version; `null` starts a new family. */
  latest?: ScaleVersion | null;
}>(), { latest: null });
const emit = defineEmits<{ saved: [scale: ScaleVersion] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const nextVersion = computed(() => Boolean(props.latest));
const form = useImansForm(scaleSchema, scaleFormState(props.latest, locale.value));
let idempotencyKey = newKey();

function newKey(): string {
  return `competency-scale:${globalThis.crypto.randomUUID()}`;
}

watch(open, (opened) => {
  if (!opened) return;
  form.reset(scaleFormState(props.latest, locale.value));
  idempotencyKey = newKey();
});

function addLevel() {
  if (form.state.levels.length >= 7) return;
  form.state.levels = [...form.state.levels, { name: '', anchor: '' }];
}

function removeLevel() {
  if (form.state.levels.length <= 2) return;
  form.state.levels = form.state.levels.slice(0, -1);
}

const publish = useHuvelaCommand<ReturnType<typeof scaleInput>, ScaleVersion>('POST', '/api/huvela/ui/competencies/scales');

async function onSubmit() {
  const saved = await publish.run(scaleInput(form.state, props.latest, locale.value), { idempotencyKey });
  if (!saved) {
    const placed = placeFailure(publish.fields, Object.keys(form.state));
    form.clearErrors();
    if (placed.fields.length > 0) form.setServerErrors(Object.fromEntries(placed.fields.map(field => [field, publish.message ?? ''])));
    if (placed.strip) form.formError.value = publish.message ?? '';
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
    :title="nextVersion ? t('huvela.competencies.scales.form.next_title', { family: latest?.family ?? '' }) : t('huvela.competencies.scales.form.create_title')"
    :form-id="form.id"
    :submit-label="t('huvela.competencies.scales.form.publish')"
    :loading="publish.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.competencies.scales.form.intro') }}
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
        :label="t('huvela.competencies.scales.fields.name')"
        required
      >
        <UInput
          v-model="form.state.name"
          class="w-full"
        />
      </UFormField>
      <UFormField
        v-if="!nextVersion"
        name="family"
        :label="t('huvela.competencies.scales.fields.family')"
        :description="t('huvela.competencies.scales.fields.family_help')"
        required
      >
        <UInput
          v-model="form.state.family"
          class="w-full"
          maxlength="48"
        />
      </UFormField>
      <UFormField
        v-else
        name="comparableWithPrevious"
        :description="t('huvela.competencies.scales.fields.comparable_help')"
      >
        <USwitch
          v-model="form.state.comparableWithPrevious"
          :label="t('huvela.competencies.scales.fields.comparable')"
        />
      </UFormField>
      <ImansFormSection
        v-for="(level, index) in form.state.levels"
        :key="index"
        :title="t('huvela.competencies.scales.fields.level', { level: index + 1 })"
      >
        <div class="flex flex-col gap-3">
          <UFormField
            :name="`levels.${index}.name`"
            :label="t('huvela.competencies.scales.fields.level_name')"
            required
          >
            <UInput
              v-model="level.name"
              class="w-full"
            />
          </UFormField>
          <UFormField
            :name="`levels.${index}.anchor`"
            :label="t('huvela.competencies.scales.fields.level_anchor')"
            :description="t('huvela.competencies.scales.fields.level_anchor_help')"
            required
          >
            <UTextarea
              v-model="level.anchor"
              class="w-full"
              :rows="2"
            />
          </UFormField>
        </div>
      </ImansFormSection>
      <div class="flex flex-wrap gap-2">
        <UButton
          :label="t('huvela.competencies.scales.fields.add_level')"
          icon="i-lucide-plus"
          color="neutral"
          variant="outline"
          :disabled="form.state.levels.length >= 7"
          @click="addLevel"
        />
        <UButton
          :label="t('huvela.competencies.scales.fields.remove_level')"
          icon="i-lucide-minus"
          color="neutral"
          variant="outline"
          :disabled="form.state.levels.length <= 2"
          @click="removeLevel"
        />
      </div>
      <ImansFormError :message="form.formError.value" />
    </UForm>
  </ImansFormSlideover>
</template>
