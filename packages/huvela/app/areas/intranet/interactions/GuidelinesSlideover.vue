<script setup lang="ts">
/**
 * The Community Guidelines before a person first takes part: the rules, then the monitoring notice
 * (who may read what, that a Content Report is not the ethics channel, how long things are kept,
 * that nothing feeds performance or pay), and "I agree to take part on these terms". Reading never
 * needs it. On confirming, the screen that asked retries what the person was doing.
 */
import { imansSanitizeRichText } from '@imans/shell/app/utils/richText';
import { computed, ref, watch } from 'vue';
import { useGuidelines, useInteractionCommands } from './queries';

const emit = defineEmits<{ confirmed: [] }>();
const open = defineModel<boolean>('open', { default: false });
const { t } = useI18n();
const formId = 'intranet-guidelines-form';
const guidelines = useGuidelines();
const commands = useInteractionCommands();
const formError = ref<string | null>(null);

watch(open, (opened) => {
  if (opened) {
    formError.value = null;
    void guidelines.refresh();
  }
});

const own = computed(() => (guidelines.data?.bodyHtml ? imansSanitizeRichText(guidelines.data.bodyHtml) : null));
/** The shipped rules and monitoring notice, one copy key each. */
const RULES = ['respect', 'harassment', 'images', 'children', 'private', 'confidential', 'polls', 'screenshots'] as const;
const NOTICE = ['who_reads', 'moderation', 'attachment_reads', 'screenshots', 'confirmations', 'not_ethics', 'retention', 'nothing_else'] as const;

async function onSubmit() {
  formError.value = null;
  const version = guidelines.data?.version;
  if (version === undefined) return;
  const done = await commands.confirmGuidelines.run({ version });
  if (!done) {
    formError.value = commands.confirmGuidelines.message ?? null;
    return;
  }
  open.value = false;
  emit('confirmed');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="t('huvela.intranet.interactions.guidelines.title')"
    :form-id="formId"
    :submit-label="t('huvela.intranet.interactions.guidelines.confirm')"
    :loading="commands.confirmGuidelines.pending"
  >
    <template #intro>
      {{ t('huvela.intranet.interactions.guidelines.intro') }}
    </template>
    <form
      :id="formId"
      class="flex flex-col gap-4"
      @submit.prevent="onSubmit"
    >
      <ImansFormError
        v-if="formError"
        :message="formError"
      />
      <!-- eslint-disable-next-line vue/no-v-html -- sanitized with the App Shell's allow-list, on the server and here -->
      <div
        v-if="own"
        class="flex flex-col gap-2 text-sm"
        v-html="own"
      />
      <section
        v-else
        class="flex flex-col gap-2"
      >
        <h3 class="font-heading text-base font-semibold text-highlighted">
          {{ t('huvela.intranet.interactions.guidelines.rules_title') }}
        </h3>
        <ul class="flex list-disc flex-col gap-1 ps-5 text-sm">
          <li
            v-for="rule in RULES"
            :key="rule"
          >
            {{ t(`huvela.intranet.interactions.guidelines.rules.${rule}`) }}
          </li>
        </ul>
      </section>
      <section class="flex flex-col gap-2 rounded-md border border-default p-3">
        <h3 class="font-heading text-base font-semibold text-highlighted">
          {{ t('huvela.intranet.interactions.guidelines.notice_title') }}
        </h3>
        <ul class="flex list-disc flex-col gap-1 ps-5 text-sm">
          <li
            v-for="line in NOTICE"
            :key="line"
          >
            {{ t(`huvela.intranet.interactions.guidelines.notice.${line}`) }}
          </li>
        </ul>
      </section>
    </form>
  </ImansFormSlideover>
</template>
