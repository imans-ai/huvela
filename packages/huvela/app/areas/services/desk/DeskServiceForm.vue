<script setup lang="ts">
/**
 * Creates or edits a Desk Service in a slideover: how it is shown (its name and one line per data
 * locale, the category, the Desk that answers) and the rules and questions of its next version (the
 * Data Class, confidential, who may open it, what the subject and the manager see, approval before
 * work, former workers; text and choice questions, one marked when it names someone else). Saving
 * keeps a draft; the list's Publish makes it the version new requests pin.
 */
import { computed, ref, watch } from 'vue';
import { SERVICE_CATEGORIES } from '../offer/types';
import { DATA_LOCALES, type ServiceEditorState, newQuestion, serviceEditorState, settingsOf, termsOf } from './editor';
import { useDeskServiceCommands } from './queries';
import { DESK_OPENERS, type DeskServiceView, type DeskView, SERVICE_DATA_CLASSES } from './types';

const props = withDefaults(defineProps<{ service?: DeskServiceView | null; desks: readonly DeskView[] }>(), { service: null });
const emit = defineEmits<{ saved: [service: DeskServiceView] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const toast = useToast();
const formId = 'huvela-services-desk-service-form';
const state = ref<ServiceEditorState>(serviceEditorState(null, locale.value));
const failure = ref<string | null>(null);
const editing = computed(() => props.service !== null);
const key = computed(() => (props.service ? props.service.key : `services.${state.value.code.trim()}`));
const commands = useDeskServiceCommands(key);
const pending = computed(() => commands.draft.pending || commands.settings.pending);

const deskItems = computed(() => props.desks.map(desk => ({ value: desk.key, label: desk.name })));
const categoryItems = computed(() => SERVICE_CATEGORIES.map(category => ({ value: category, label: t(`huvela.services.offer.categories.${category}`) })));
const classItems = computed(() => SERVICE_DATA_CLASSES.map(item => ({ value: item, label: t(`huvela.services.desk.settings.services.classes.${item}`) })));
const openerItems = computed(() => DESK_OPENERS.map(item => ({ value: item, label: t(`huvela.services.desk.settings.services.opener.${item}`) })));
const typeItems = computed(() => (['text', 'single_choice', 'multi_choice'] as const).map(item => ({ value: item, label: t(`huvela.services.desk.settings.services.types.${item}`) })));

watch(open, (opened) => {
  if (!opened) return;
  state.value = serviceEditorState(props.service, locale.value);
  failure.value = null;
});

function addQuestion() {
  state.value.questions = [...state.value.questions, newQuestion(state.value.questions)];
}

function removeQuestion(index: number) {
  state.value.questions = state.value.questions.filter((_, position) => position !== index);
}

async function onSubmit() {
  failure.value = null;
  const drafted = await commands.draft.run({ terms: termsOf(state.value, locale.value) }, props.service ? { expectedVersion: props.service.version } : {});
  if (!drafted) {
    failure.value = commands.draft.message ?? null;
    return;
  }
  const saved = await commands.settings.run(settingsOf(state.value), { expectedVersion: drafted.version });
  if (!saved) {
    failure.value = commands.settings.message ?? null;
    return;
  }
  open.value = false;
  toast.add({ title: t('huvela.services.desk.settings.services.saved'), color: 'success', icon: 'i-lucide-check' });
  emit('saved', saved);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="editing ? t('huvela.services.desk.settings.services.edit', { name: state.labels['pt-br'] || state.labels.en || state.labels.es || key }) : t('huvela.services.desk.settings.services.add')"
    :form-id="formId"
    :submit-label="t('huvela.services.desk.settings.services.save')"
    :loading="pending"
  >
    <form
      :id="formId"
      class="flex flex-col gap-6"
      @submit.prevent="onSubmit"
    >
      <ImansFormError
        v-if="failure"
        :message="failure"
      />
      <section class="flex flex-col gap-4">
        <ImansSectionHeader :title="t('huvela.services.desk.settings.services.sections.settings')" />
        <UFormField
          v-if="!editing"
          name="key"
          :label="t('huvela.services.desk.settings.services.code')"
          :description="t('huvela.services.desk.settings.services.code_hint')"
          required
        >
          <UInput
            v-model="state.code"
            class="w-full"
            maxlength="40"
          />
        </UFormField>
        <UFormField
          v-for="item in DATA_LOCALES"
          :key="`label-${item}`"
          :name="`labels.${item}`"
          :label="t('huvela.services.desk.settings.services.label', { locale: item })"
        >
          <UInput
            v-model="state.labels[item]"
            class="w-full"
            maxlength="120"
          />
        </UFormField>
        <UFormField
          v-for="item in DATA_LOCALES"
          :key="`summary-${item}`"
          :name="`summaries.${item}`"
          :label="t('huvela.services.desk.settings.services.summary', { locale: item })"
        >
          <UInput
            v-model="state.summaries[item]"
            class="w-full"
            maxlength="300"
          />
        </UFormField>
        <UFormField
          name="category"
          :label="t('huvela.services.desk.settings.services.category')"
        >
          <USelect
            v-model="state.category"
            class="w-full"
            :items="categoryItems"
          />
        </UFormField>
        <UFormField
          name="deskKey"
          :label="t('huvela.services.desk.settings.services.desk')"
          required
        >
          <USelect
            v-model="state.deskKey"
            class="w-full"
            :items="deskItems"
          />
        </UFormField>
      </section>
      <section class="flex flex-col gap-4">
        <ImansSectionHeader :title="t('huvela.services.desk.settings.services.sections.terms')" />
        <UFormField
          name="firstResponseDays"
          :label="t('huvela.services.levels.first_response_days')"
          :description="t('huvela.services.levels.optional_target')"
        >
          <UInput
            v-model="state.firstResponseDays"
            class="w-full"
            inputmode="numeric"
          />
        </UFormField>
        <UFormField
          name="resolutionDays"
          :label="t('huvela.services.levels.resolution_days')"
          :description="t('huvela.services.levels.optional_target')"
        >
          <UInput
            v-model="state.resolutionDays"
            class="w-full"
            inputmode="numeric"
          />
        </UFormField>
        <UFormField
          name="dataClass"
          :label="t('huvela.services.desk.settings.services.data_class')"
        >
          <USelect
            v-model="state.dataClass"
            class="w-full"
            :items="classItems"
          />
        </UFormField>
        <USwitch
          v-model="state.restricted"
          :label="t('huvela.services.desk.settings.services.restricted')"
        />
        <USwitch
          v-model="state.kiosk"
          :label="t('huvela.services.kiosk.setting')"
          :description="t('huvela.services.kiosk.setting_help')"
        />
        <UFormField
          name="openers"
          :label="t('huvela.services.desk.settings.services.openers')"
        >
          <UCheckboxGroup
            v-model="state.openers"
            :items="openerItems"
          />
        </UFormField>
        <USwitch
          v-if="state.openers.includes('manager_about')"
          v-model="state.subjectSees"
          :label="t('huvela.services.desk.settings.services.subject_sees')"
        />
        <USwitch
          v-model="state.managerStatus"
          :label="t('huvela.services.desk.settings.services.manager_sees')"
        />
        <USwitch
          v-model="state.approval"
          :label="t('huvela.services.desk.settings.services.approval')"
        />
        <USwitch
          v-model="state.former"
          :label="t('huvela.services.desk.settings.services.former')"
        />
      </section>
      <section class="flex flex-col gap-4">
        <ImansSectionHeader :title="t('huvela.services.desk.settings.services.sections.form')" />
        <fieldset
          v-for="(question, index) in state.questions"
          :key="question.id"
          class="flex flex-col gap-3 rounded-md border border-default p-4"
        >
          <legend class="px-1 text-sm font-medium text-highlighted">
            {{ t('huvela.services.desk.settings.services.question', { number: index + 1 }) }}
          </legend>
          <UFormField
            :name="`form.${index}.text`"
            :label="t('huvela.services.desk.settings.services.question_text', { locale })"
            required
          >
            <UInput
              v-model="question.text"
              class="w-full"
              maxlength="300"
            />
          </UFormField>
          <UFormField
            :name="`form.${index}.type`"
            :label="t('huvela.services.desk.settings.services.question_type')"
          >
            <USelect
              v-model="question.type"
              class="w-full"
              :items="typeItems"
            />
          </UFormField>
          <UFormField
            v-if="question.type !== 'text'"
            :name="`form.${index}.options`"
            :label="t('huvela.services.desk.settings.services.options')"
            required
          >
            <UTextarea
              v-model="question.options"
              class="w-full"
              :rows="3"
            />
          </UFormField>
          <USwitch
            v-model="question.required"
            :label="t('huvela.services.desk.settings.services.required')"
          />
          <USwitch
            v-model="question.otherParty"
            :label="t('huvela.services.desk.settings.services.other_party')"
          />
          <UButton
            v-if="state.questions.length > 1"
            class="self-start"
            variant="outline"
            color="neutral"
            icon="i-lucide-trash-2"
            :label="t('huvela.services.desk.settings.services.remove_question', { number: index + 1 })"
            @click="removeQuestion(index)"
          />
        </fieldset>
        <UButton
          class="self-start"
          variant="outline"
          color="neutral"
          icon="i-lucide-plus"
          :label="t('huvela.services.desk.settings.services.add_question')"
          @click="addQuestion"
        />
      </section>
    </form>
  </ImansFormSlideover>
</template>
