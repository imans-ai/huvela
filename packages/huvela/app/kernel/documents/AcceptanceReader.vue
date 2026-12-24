<script setup lang="ts">
/**
 * The reading mode of one text asked of the viewer: the text at the page's full width (it fills the
 * screen on a phone), exactly as stored and never translated, and a sticky action bar that names
 * the level in its button ("Acknowledge" or "Sign"). Pressing it asks once more, with the exact
 * statement, before anything is recorded: seeing a text is not agreeing to it, nothing is gated on
 * scrolling, and nothing turns silence into an Acceptance. The hash of what was shown goes back
 * with the confirmation, so a text that changed meanwhile is refused. Once accepted, the receipt
 * (version, hash, time and how) shows under the text.
 */
import { computed, shallowRef } from 'vue';
import { HuvelaRegion } from '../screens';
import AcceptanceReceipt from './AcceptanceReceipt.vue';
import { type AcceptanceRequestView, type AcceptanceToShow, statementLocaleOf } from './acceptance';
import { useAccept, useAcceptanceToShow } from './acceptance-queries';
import { typeLabel } from './forms';

const props = defineProps<{ request: AcceptanceRequestView }>();
const emit = defineEmits<{ accepted: [request: AcceptanceRequestView] }>();

const { t, locale } = useI18n();
const confirm = useImansConfirm();
const label = (key: string) => t(key);
const statementLocale = computed(() => statementLocaleOf(locale.value));
const shown = useAcceptanceToShow(() => props.request.id, statementLocale);
const accept = useAccept(() => props.request.id);
const recorded = shallowRef<AcceptanceRequestView | null>(null);

const current = computed(() => (recorded.value?.id === props.request.id ? recorded.value : props.request));
const name = computed(() => props.request.title || typeLabel(props.request.type, label));
const waiting = computed(() => current.value.state === 'pending');

async function onAccept(data: AcceptanceToShow) {
  const level = props.request.level;
  const ok = await confirm({
    title: t(`huvela.acceptance.reader.confirm.title.${level}`, { name: name.value }),
    description: data.statement,
    confirmLabel: t(`huvela.acceptance.reader.confirm.submit.${level}`),
    icon: 'i-lucide-signature',
  });
  if (!ok) return;
  const done = await accept.run({ contentHash: data.contentHash, locale: data.locale, confirmed: true }, { expectedVersion: props.request.version });
  if (!done) return;
  recorded.value = done;
  emit('accepted', done);
}
</script>

<template>
  <article
    class="flex flex-col gap-4"
    :aria-label="name"
  >
    <div class="flex flex-col gap-1">
      <h2 class="font-heading text-lg font-medium text-highlighted">
        {{ name }}
      </h2>
      <p class="text-sm text-muted">
        {{ t('huvela.acceptance.reader.subtitle', { level: t(`huvela.acceptance.levels.${request.level}`), number: request.versionNumber }) }}
      </p>
    </div>
    <HuvelaRegion :query="shown">
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <iframe
            v-if="data.content.kind === 'html'"
            :srcdoc="data.content.html"
            :title="t('huvela.acceptance.dialog.text_frame', { name })"
            sandbox=""
            referrerpolicy="no-referrer"
            class="h-[70dvh] w-full rounded-md border border-default bg-default"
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
              class="min-h-16 justify-center self-stretch @3xl:min-h-0 @3xl:self-start"
            />
          </div>
          <p
            v-if="request.agreedValue"
            class="text-sm"
          >
            {{ t('huvela.acceptance.dialog.agreed_value', { value: request.agreedValue }) }}
          </p>
          <UAlert
            v-if="waiting && !data.builtIn"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            :title="t('huvela.acceptance.dialog.provider_needed')"
          />
          <AcceptanceReceipt
            v-if="current.acceptance"
            :request="current"
          />
          <p
            v-else-if="!waiting"
            class="text-sm text-muted"
          >
            {{ t(`huvela.acceptance.request_states.${current.state}`) }}
          </p>
          <div
            v-if="waiting"
            class="sticky bottom-0 z-10 flex flex-col gap-3 border-t border-default bg-default py-3 @3xl:flex-row @3xl:items-center"
          >
            <p class="min-w-0 flex-1 text-sm text-muted">
              {{ t(`huvela.acceptance.reader.bar.${request.level}`) }}
            </p>
            <p
              v-if="accept.message"
              class="text-sm text-error"
              role="alert"
            >
              {{ accept.message }}
            </p>
            <UButton
              :label="t(`huvela.acceptance.reader.action.${request.level}`)"
              :loading="accept.pending"
              :disabled="!data.builtIn"
              icon="i-lucide-signature"
              color="primary"
              class="min-h-16 justify-center @3xl:min-h-0"
              @click="onAccept(data)"
            />
          </div>
        </div>
      </template>
    </HuvelaRegion>
  </article>
</template>
