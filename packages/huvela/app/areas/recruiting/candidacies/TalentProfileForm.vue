<script setup lang="ts">
/**
 * Edits a candidate's Talent Profile: the headline and summary, experience and languages as the
 * candidate gave them, skill tags from the Organization's list, and the current CV (PDF or an
 * image). There is no field for age, sex, marital status, family, religion, a photograph, health or
 * a criminal record (ADR 0073).
 */
import { computed, ref, watch } from 'vue';
import { useCatalogOptions } from '../../../kernel/catalog';
import { ACCEPTED_FILES, fileProblem, toBase64 } from '../../../kernel/documents';
import { useTalentCommands } from './queries';
import { LANGUAGE_LEVELS, type TalentProfileView } from './types';

const props = defineProps<{ profile: TalentProfileView }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { default: false });

interface ExperienceLine { title: string; organization: string; from: string; to: string }
interface LanguageLine { language: string; level: (typeof LANGUAGE_LEVELS)[number] }

const { t } = useI18n();
const formId = 'recruiting-talent-profile-form';
const headline = ref('');
const summary = ref('');
const experience = ref<ExperienceLine[]>([]);
const languages = ref<LanguageLine[]>([]);
const tags = ref<string[]>([]);
const file = ref<File | null | undefined>(null);
const formError = ref<string | null>(null);
const commands = useTalentCommands(() => props.profile.personId);
const { options: tagItems } = useCatalogOptions('recruiting.tag');

const levelItems = computed(() => LANGUAGE_LEVELS.map(value => ({ value, label: t(`huvela.recruiting.talent.levels.${value}`) })));
const pending = computed(() => commands.profile.pending || commands.tags.pending || commands.cv.pending);

watch(open, (opened) => {
  if (!opened) return;
  headline.value = props.profile.headline ?? '';
  summary.value = props.profile.summary ?? '';
  experience.value = props.profile.experience.map(entry => ({ title: entry.title, organization: entry.organization ?? '', from: entry.from ?? '', to: entry.to ?? '' }));
  languages.value = props.profile.languages.map(entry => ({ language: entry.language, level: entry.level }));
  tags.value = [...(props.profile.tags ?? [])];
  file.value = null;
  formError.value = null;
});

const blank = (value: string) => (value.trim() === '' ? null : value.trim());

async function onSubmit() {
  formError.value = null;
  const saved = await commands.profile.run({
    headline: blank(headline.value),
    summary: blank(summary.value),
    experience: experience.value.filter(entry => entry.title.trim() !== '').map(entry => ({ title: entry.title.trim(), organization: blank(entry.organization), from: blank(entry.from), to: blank(entry.to), description: null })),
    languages: languages.value.filter(entry => entry.language.trim() !== '').map(entry => ({ language: entry.language.trim(), level: entry.level })),
  }, { expectedVersion: props.profile.version });
  if (!saved) {
    formError.value = commands.profile.message ?? null;
    return;
  }
  let version = saved.version;
  if (props.profile.tags !== null && tags.value.join(',') !== (props.profile.tags ?? []).join(',')) {
    const tagged = await commands.tags.run({ tags: tags.value }, { expectedVersion: version });
    if (!tagged) {
      formError.value = commands.tags.message ?? null;
      return;
    }
    version = tagged.version;
  }
  if (file.value) {
    if (fileProblem(file.value) !== null) {
      formError.value = t('huvela.recruiting.talent.form.file_too_large');
      return;
    }
    const content = toBase64(new Uint8Array(await file.value.arrayBuffer()));
    const stored = await commands.cv.run({ file: { name: file.value.name, content } }, { expectedVersion: version });
    if (!stored) {
      formError.value = commands.cv.message ?? null;
      return;
    }
  }
  open.value = false;
  emit('saved');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.recruiting.talent.form.title')"
    :form-id="formId"
    :submit-label="t('huvela.recruiting.talent.form.submit')"
    :loading="pending"
    :dirty="true"
  >
    <template #intro>
      {{ t('huvela.recruiting.talent.form.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        name="headline"
        :label="t('huvela.recruiting.talent.fields.headline')"
      >
        <UInput
          v-model="headline"
          class="w-full"
        />
      </UFormField>
      <UFormField
        name="summary"
        :label="t('huvela.recruiting.talent.fields.summary')"
      >
        <UTextarea
          v-model="summary"
          class="w-full"
          :rows="3"
        />
      </UFormField>
      <fieldset class="flex flex-col gap-2">
        <legend class="font-medium text-highlighted">
          {{ t('huvela.recruiting.talent.fields.experience') }}
        </legend>
        <div
          v-for="(entry, index) in experience"
          :key="index"
          class="grid gap-2 rounded-md border border-default p-3 @3xl:grid-cols-2"
        >
          <UInput
            v-model="entry.title"
            :placeholder="t('huvela.recruiting.talent.fields.experience_title')"
            :aria-label="t('huvela.recruiting.talent.fields.experience_title')"
          />
          <UInput
            v-model="entry.organization"
            :placeholder="t('huvela.recruiting.talent.fields.organization')"
            :aria-label="t('huvela.recruiting.talent.fields.organization')"
          />
          <UInput
            v-model="entry.from"
            type="month"
            :aria-label="t('huvela.recruiting.talent.fields.from')"
          />
          <UInput
            v-model="entry.to"
            type="month"
            :aria-label="t('huvela.recruiting.talent.fields.to')"
          />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-trash-2"
            :label="t('huvela.recruiting.talent.form.remove')"
            @click="experience.splice(index, 1)"
          />
        </div>
        <UButton
          class="self-start"
          color="neutral"
          variant="outline"
          icon="i-lucide-plus"
          :label="t('huvela.recruiting.talent.form.add_experience')"
          @click="experience.push({ title: '', organization: '', from: '', to: '' })"
        />
      </fieldset>
      <fieldset class="flex flex-col gap-2">
        <legend class="font-medium text-highlighted">
          {{ t('huvela.recruiting.talent.fields.languages') }}
        </legend>
        <div
          v-for="(entry, index) in languages"
          :key="index"
          class="flex flex-wrap items-center gap-2"
        >
          <UInput
            v-model="entry.language"
            class="flex-1"
            :aria-label="t('huvela.recruiting.talent.fields.language')"
          />
          <USelect
            v-model="entry.level"
            class="w-40"
            :items="levelItems"
            :aria-label="t('huvela.recruiting.talent.fields.level')"
          />
          <ImansIconButton
            icon="i-lucide-trash-2"
            :label="t('huvela.recruiting.talent.form.remove')"
            @click="languages.splice(index, 1)"
          />
        </div>
        <UButton
          class="self-start"
          color="neutral"
          variant="outline"
          icon="i-lucide-plus"
          :label="t('huvela.recruiting.talent.form.add_language')"
          @click="languages.push({ language: '', level: 'intermediate' })"
        />
      </fieldset>
      <UFormField
        v-if="profile.tags !== null"
        name="tags"
        :label="t('huvela.recruiting.talent.fields.tags')"
      >
        <USelectMenu
          v-model="tags"
          class="w-full"
          multiple
          value-key="value"
          :items="tagItems"
        />
      </UFormField>
      <UFormField
        name="file"
        :label="t('huvela.recruiting.talent.fields.cv')"
        :description="t('huvela.recruiting.talent.form.cv_help')"
      >
        <UFileUpload
          v-model="file"
          class="w-full"
          :accept="ACCEPTED_FILES"
          layout="list"
          :label="t('huvela.recruiting.talent.form.cv_drop')"
        />
      </UFormField>
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
