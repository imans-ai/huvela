<script setup lang="ts">
/**
 * The acceptance dialog: the exact text a person is asked to accept, shown as stored (a generated
 * text in a sandboxed frame, any other file through a short-lived download), the statement they
 * make, in their locale, and the confirmation. The legal text is shown as written and never
 * translated; only the statement and the screen's copy follow the locale. On submit it sends the
 * hash of what was shown, so a text that changed meanwhile is refused instead of accepted.
 * Works at phone width.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { HuvelaRegion } from '../screens';
import { type AcceptanceRequestView, statementLocaleOf } from './acceptance';
import { useAccept, useAcceptanceToShow } from './acceptance-queries';
import { typeLabel } from './forms';

const props = defineProps<{ request: AcceptanceRequestView }>();
const emit = defineEmits<{ accepted: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const label = (key: string) => t(key);
const statementLocale = computed(() => statementLocaleOf(locale.value));
const shown = useAcceptanceToShow(() => props.request.id, statementLocale);
const accept = useAccept(() => props.request.id);

const schema = z.object({ confirmed: z.boolean() });
interface AcceptState {
  confirmed: boolean;
}
const form = useImansForm(schema, { confirmed: false } as AcceptState);
const confirmError = ref<string | undefined>(undefined);

watch(open, (opened) => {
  if (!opened) return;
  form.reset({ confirmed: false });
  confirmError.value = undefined;
});

const name = computed(() => props.request.title || typeLabel(props.request.type, label));

async function onSubmit() {
  confirmError.value = undefined;
  form.formError.value = null;
  const data = shown.data;
  if (!data) return;
  if (!form.state.confirmed) {
    confirmError.value = t('huvela.acceptance.dialog.confirm_required');
    return;
  }
  const done = await accept.run({ contentHash: data.contentHash, locale: data.locale, confirmed: true }, { expectedVersion: props.request.version });
  if (!done) {
    form.formError.value = accept.message ?? null;
    return;
  }
  form.markSaved();
  open.value = false;
  emit('accepted');
}
</script>

<template>
  <ImansFormSlideover
    v-model:open="open"
    :title="name"
    :form-id="form.id"
    :submit-label="t(`huvela.acceptance.dialog.submit.${request.level}`)"
    :loading="accept.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t(`huvela.acceptance.dialog.intro.${request.level}`) }}
    </template>
    <HuvelaRegion :query="shown">
      <template #default="{ data }">
        <UForm
          :id="form.id"
          :ref="form.id"
          :schema="form.schema"
          :state="form.state"
          class="flex flex-col gap-4"
          @submit="onSubmit"
        >
          <iframe
            v-if="data.content.kind === 'html'"
            :srcdoc="data.content.html"
            :title="t('huvela.acceptance.dialog.text_frame', { name })"
            sandbox=""
            referrerpolicy="no-referrer"
            class="h-96 w-full rounded-md border border-default bg-default"
          />
          <div
            v-else
            class="flex flex-col gap-2 rounded-md border border-default bg-default p-4"
          >
            <p class="text-sm text-muted">
              {{ t('huvela.acceptance.dialog.file_help') }}
            </p>
            <UButton
              :label="t('huvela.acceptance.dialog.open_file', { file: data.content.fileName })"
              :to="data.content.link.url"
              icon="i-lucide-download"
              color="neutral"
              variant="outline"
              external
              class="self-start"
            />
          </div>
          <p
            v-if="request.agreedValue"
            class="text-sm"
          >
            {{ t('huvela.acceptance.dialog.agreed_value', { value: request.agreedValue }) }}
          </p>
          <UAlert
            v-if="!data.builtIn"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            :title="t('huvela.acceptance.dialog.provider_needed')"
          />
          <UFormField
            name="confirmed"
            :error="confirmError"
          >
            <UCheckbox
              v-model="form.state.confirmed"
              :label="data.statement"
            />
          </UFormField>
          <p class="text-xs text-muted">
            {{ t('huvela.acceptance.dialog.evidence_note') }}
          </p>
          <ImansFormError :message="form.formError.value" />
        </UForm>
      </template>
    </HuvelaRegion>
  </ImansFormSlideover>
</template>
