<script setup lang="ts">
/**
 * The ceremony dialog (ADR 0156): several texts handed to a person at once (an equipment term, a
 * PPE card, a set of rules), each shown exactly as stored with its own statement, and one
 * confirmation that accepts every one of them. Each text keeps its own Acceptance, statement and
 * hash; the dialog sends back the ceremony's hash, so a text that changed or was answered meanwhile
 * refuses the whole ceremony instead of accepting part of it. Pass the requests from
 * `ceremonyCandidates` and mount it only when there is at least one. Works at phone width.
 */
import { computed, ref, watch } from 'vue';
import { z } from 'zod';
import { HuvelaRegion } from '../screens';
import { type AcceptanceRequestView, type AcceptanceToShow, statementLocaleOf } from './acceptance';
import { useAcceptBundle, useAcceptanceBundleToShow } from './acceptance-queries';
import { typeLabel } from './forms';

const props = defineProps<{ requests: readonly AcceptanceRequestView[] }>();
const emit = defineEmits<{ accepted: [] }>();
const open = defineModel<boolean>('open', { default: false });

const { t, locale } = useI18n();
const label = (key: string) => t(key);
const statementLocale = computed(() => statementLocaleOf(locale.value));
const ids = computed(() => props.requests.map(request => request.id));
const shown = useAcceptanceBundleToShow(ids, statementLocale);
const accept = useAcceptBundle();

const schema = z.object({ confirmed: z.boolean() });
interface CeremonyState {
  confirmed: boolean;
}
const form = useImansForm(schema, { confirmed: false } as CeremonyState);
const confirmError = ref<string | undefined>(undefined);

watch(open, (opened) => {
  if (!opened) return;
  form.reset({ confirmed: false });
  confirmError.value = undefined;
});

const nameOf = (item: AcceptanceToShow) => item.request.title || typeLabel(item.request.type, label);

async function onSubmit() {
  confirmError.value = undefined;
  form.formError.value = null;
  const data = shown.data;
  if (!data) return;
  if (!form.state.confirmed) {
    confirmError.value = t('huvela.acceptance.ceremony.confirm_required');
    return;
  }
  const done = await accept.run({ acceptanceIds: ids.value, hash: data.hash, locale: data.locale, confirmed: true });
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
    :title="t('huvela.acceptance.ceremony.title')"
    :form-id="form.id"
    :submit-label="t('huvela.acceptance.ceremony.submit')"
    :loading="accept.pending"
    :dirty="form.isDirty.value"
  >
    <template #intro>
      {{ t('huvela.acceptance.ceremony.intro') }}
    </template>
    <HuvelaRegion :query="shown">
      <template #default="{ data }">
        <UForm
          :id="form.id"
          :ref="form.id"
          :schema="form.schema"
          :state="form.state"
          class="flex flex-col gap-6"
          @submit="onSubmit"
        >
          <p class="text-sm text-muted">
            {{ t('huvela.acceptance.ceremony.count', data.items.length) }}
          </p>
          <section
            v-for="(item, index) in data.items"
            :key="item.request.id"
            class="flex flex-col gap-3"
          >
            <h3 class="text-sm font-medium">
              {{ t('huvela.acceptance.ceremony.item', { index: index + 1, count: data.items.length, name: nameOf(item) }) }}
            </h3>
            <iframe
              v-if="item.content.kind === 'html'"
              :srcdoc="item.content.html"
              :title="t('huvela.acceptance.dialog.text_frame', { name: nameOf(item) })"
              sandbox=""
              referrerpolicy="no-referrer"
              class="h-72 w-full rounded-md border border-default bg-default"
            />
            <div
              v-else
              class="flex flex-col gap-2 rounded-md border border-default bg-default p-4"
            >
              <p class="text-sm text-muted">
                {{ t('huvela.acceptance.dialog.file_help') }}
              </p>
              <UButton
                :label="t('huvela.acceptance.dialog.open_file', { file: item.content.fileName })"
                :to="item.content.link.url"
                icon="i-lucide-download"
                color="neutral"
                variant="outline"
                external
                class="self-start"
              />
            </div>
            <p
              v-if="item.request.agreedValue"
              class="text-sm"
            >
              {{ t('huvela.acceptance.dialog.agreed_value', { value: item.request.agreedValue }) }}
            </p>
            <p class="text-sm">
              {{ item.statement }}
            </p>
          </section>
          <UAlert
            v-if="data.items.some(item => !item.builtIn)"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            :title="t('huvela.acceptance.ceremony.provider_needed')"
          />
          <UFormField
            name="confirmed"
            :error="confirmError"
          >
            <UCheckbox
              v-model="form.state.confirmed"
              :label="t('huvela.acceptance.ceremony.confirm')"
            />
          </UFormField>
          <p class="text-xs text-muted">
            {{ t('huvela.acceptance.ceremony.evidence_note') }}
          </p>
          <ImansFormError :message="form.formError.value" />
        </UForm>
      </template>
    </HuvelaRegion>
  </ImansFormSlideover>
</template>
