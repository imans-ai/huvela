<script setup lang="ts">
/**
 * Opens an Opening on an authorised requisition: its title, the Pipeline Template whose stages it
 * copies, and whether it is confidential (only its team and a Grant for confidential Openings will
 * reach it). The actor becomes its lead recruiter and the requisition's hiring manager joins its
 * team; the record page changes the team afterwards.
 */
import { computed, ref, watch } from 'vue';
import { newIdempotencyKey, useRecruitingConfiguration } from '../configuration';
import { useRequisitions } from '../requisitions';
import { useOpeningCommands } from './queries';
import type { OpeningResult } from './types';

const props = withDefaults(defineProps<{ requisitionId?: string | null }>(), { requisitionId: null });
const emit = defineEmits<{ saved: [result: OpeningResult] }>();
const open = defineModel<boolean>('open', { default: false });

const { t } = useI18n();
const formId = 'recruiting-opening-form';
const formError = ref<string | null>(null);
const requisition = ref('');
const template = ref('');
const title = ref('');
const confidential = ref(false);
const affirmativeMode = ref('none');
const targetGroups = ref('');
const reveal = ref('default');
const k = (key: string) => `huvela.recruiting.selection_support.${key}`;
const modeItems = computed(() => ['none', 'preferential', 'exclusive'].map(value => ({ value, label: t(k(value)) })));
const revealItems = computed(() => ['default', 'immediate', 'screening', 'assessment', 'interview', 'decision', 'offer'].map(value => ({ value, label: ['default', 'immediate'].includes(value) ? t(k(value)) : t(`huvela.recruiting.configuration.stage_kinds.${value}`) })));
let idempotencyKey = newIdempotencyKey();

const requisitions = useRequisitions({ state: 'authorised' });
const configuration = useRecruitingConfiguration();
const commands = useOpeningCommands();

const requisitionItems = computed(() => (requisitions.data ?? []).map(item => ({ value: item.id, label: `${item.number} · ${item.title}` })));
const templateItems = computed(() => (configuration.data?.templates ?? []).filter(item => item.active).map(item => ({ value: item.id, label: item.name })));

watch(open, (opened) => {
  if (!opened) return;
  requisition.value = props.requisitionId ?? '';
  template.value = templateItems.value[0]?.value ?? '';
  title.value = '';
  confidential.value = configuration.data?.settings.confidentialByDefault ?? false;
  affirmativeMode.value = 'none';
  targetGroups.value = '';
  reveal.value = 'default';
  formError.value = null;
  idempotencyKey = newIdempotencyKey();
});

async function onSubmit() {
  const saved = await commands.open.run({
    requisitionId: requisition.value,
    templateId: template.value,
    title: title.value.trim() || null,
    confidential: confidential.value,
    affirmativeMode: affirmativeMode.value,
    targetGroups: affirmativeMode.value === 'none' ? [] : targetGroups.value.split(',').map(item => item.trim()).filter(Boolean),
    ...(reveal.value === 'default' ? {} : { identityHiddenUntil: reveal.value === 'immediate' ? null : reveal.value }),
  }, { idempotencyKey });
  if (!saved) {
    formError.value = commands.open.message ?? null;
    return;
  }
  open.value = false;
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.recruiting.openings.form.title')"
    :form-id="formId"
    :submit-label="t('huvela.recruiting.openings.form.submit')"
    :loading="commands.open.pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.recruiting.openings.form.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="requisitionId"
        :label="t('huvela.recruiting.openings.fields.requisition')"
        required
      >
        <USelect
          v-model="requisition"
          class="w-full"
          :items="requisitionItems"
          :disabled="Boolean(requisitionId)"
        />
      </UFormField>
      <UFormField
        name="templateId"
        :label="t('huvela.recruiting.openings.fields.template')"
        :description="t('huvela.recruiting.openings.form.template_help')"
        required
      >
        <USelect
          v-model="template"
          class="w-full"
          :items="templateItems"
        />
      </UFormField>
      <UFormField
        name="title"
        :label="t('huvela.recruiting.openings.fields.title')"
        :description="t('huvela.recruiting.openings.form.title_help')"
      >
        <UInput
          v-model="title"
          class="w-full"
        />
      </UFormField>
      <UCheckbox
        v-model="confidential"
        :label="t('huvela.recruiting.openings.fields.confidential')"
        :description="t('huvela.recruiting.openings.form.confidential_help')"
      />
      <UFormField :label="t(k('reveal_identity'))">
        <USelect
          v-model="reveal"
          :items="revealItems"
        />
      </UFormField>
      <UFormField :label="t(k('affirmative_mode'))">
        <USelect
          v-model="affirmativeMode"
          :items="modeItems"
        />
      </UFormField>
      <UFormField
        v-if="affirmativeMode !== 'none'"
        :label="t(k('target_groups'))"
        required
      >
        <UInput v-model="targetGroups" />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
