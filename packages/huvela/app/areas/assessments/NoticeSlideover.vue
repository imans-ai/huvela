<script setup lang="ts">
/**
 * The notice a Person accepts before an Application: what it is and is not, who sees the result,
 * how long it is kept, and that declining changes nothing. The Person picks a locale the instrument
 * is offered in, reads the notice in it and confirms; the hash of exactly the text shown goes with
 * the start (from the catalogue) or the acceptance (of an offer).
 */
import { ref, watch } from 'vue';
import type { NoticeView } from './model';
import { useAssessmentAction, useNoticeReader } from './queries';

const props = defineProps<{
  instrumentId: string;
  locales: readonly string[];
  /** An offer being accepted, with the version last read; none when starting from the catalogue. */
  offer?: { readonly applicationId: string; readonly version: number } | null;
}>();
const emit = defineEmits<{ started: [applicationId: string] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const readNotice = useNoticeReader();
const chosen = ref('');
const shown = ref<NoticeView | null>(null);
const confirmed = ref(false);
const loadError = ref<string | null>(null);
const formError = ref<string | null>(null);
const startCommand = useAssessmentAction<{ instrumentId: string; locale: string; notice: { hash: string; confirmed: boolean } }, { id: string }>('POST', 'applications');
const acceptCommand = useAssessmentAction<{ locale: string; notice: { hash: string; confirmed: boolean } }, { id: string }>('POST', () => `applications/${props.offer?.applicationId ?? ''}/accept`);

async function load(): Promise<void> {
  shown.value = null;
  loadError.value = null;
  if (!chosen.value) return;
  try {
    shown.value = await readNotice({ instrumentId: props.instrumentId, locale: chosen.value, applicationId: props.offer?.applicationId ?? null });
  }
  catch {
    loadError.value = t('huvela.assessments.notice.load_failed');
  }
}

watch(open, (opened) => {
  if (!opened) return;
  confirmed.value = false;
  formError.value = null;
  chosen.value = props.locales.includes(locale.value) ? locale.value : props.locales[0] ?? '';
  void load();
});
watch(chosen, () => {
  if (open.value) void load();
});

const localeItems = () => props.locales.map(code => ({ value: code, label: t(`huvela.assessments.locales.${code}`) }));

async function onSubmit(): Promise<void> {
  if (!shown.value || !confirmed.value) {
    formError.value = t('huvela.assessments.notice.confirm_first');
    return;
  }
  const notice = { hash: shown.value.hash, confirmed: true };
  const done = props.offer
    ? await acceptCommand.run({ locale: chosen.value, notice }, { expectedVersion: props.offer.version })
    : await startCommand.run({ instrumentId: props.instrumentId, locale: chosen.value, notice });
  if (!done) {
    formError.value = (props.offer ? acceptCommand.message : startCommand.message) ?? null;
    return;
  }
  open.value = false;
  emit('started', done.id);
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.assessments.notice.title')"
    form-id="assessments-notice"
    :submit-label="props.offer ? t('huvela.assessments.notice.accept') : t('huvela.assessments.notice.start')"
    :loading="startCommand.pending || acceptCommand.pending"
    :dirty="confirmed"
  >
    <template #intro>
      {{ t('huvela.assessments.notice.intro') }}
    </template>
    <form
      id="assessments-notice"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <UFormField
        v-if="props.locales.length > 1"
        :label="t('huvela.assessments.notice.locale')"
        name="locale"
      >
        <USelect
          v-model="chosen"
          class="w-full"
          :items="localeItems()"
        />
      </UFormField>
      <div
        v-if="shown"
        class="flex flex-col gap-2 rounded-md border border-default p-4 text-sm"
        :lang="shown.locale"
      >
        <p
          v-for="paragraph in shown.paragraphs"
          :key="paragraph"
        >
          {{ paragraph }}
        </p>
      </div>
      <USkeleton
        v-else-if="!loadError"
        class="h-40 w-full"
      />
      <ImansFormError :message="loadError" />
      <UCheckbox
        v-model="confirmed"
        :label="t('huvela.assessments.notice.confirm')"
        :disabled="!shown"
      />
      <ImansFormError :message="formError" />
    </form>
  </ImansFormSlideover>
</template>
