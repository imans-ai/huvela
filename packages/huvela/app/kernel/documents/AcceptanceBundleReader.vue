<script setup lang="ts">
/**
 * The reading mode of several texts at once (the acceptance ceremony): stacked cards, each with its
 * own statement and a button that opens its full text in place, exactly as stored and never
 * translated, then one sticky bar and one confirmation for all of them. Each text keeps its own
 * Acceptance, statement and hash; the ceremony's hash goes back with the confirmation, so a text
 * that changed or was answered meanwhile refuses the whole ceremony instead of accepting part of
 * it. Nothing is gated on opening or scrolling: the confirmation dialog repeats what is being
 * agreed to. Pass the requests from `ceremonyCandidates`. No animation: a card opens at once.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../screens';
import { type AcceptanceRequestView, type AcceptanceToShow, type BundleResult, type BundleToShow, statementLocaleOf } from './acceptance';
import { useAcceptBundle, useAcceptanceBundleToShow } from './acceptance-queries';
import { typeLabel } from './forms';

const props = defineProps<{ requests: readonly AcceptanceRequestView[] }>();
const emit = defineEmits<{ accepted: [result: BundleResult] }>();

const { t, locale } = useI18n();
const confirm = useImansConfirm();
const label = (key: string) => t(key);
const statementLocale = computed(() => statementLocaleOf(locale.value));
const ids = computed(() => props.requests.map(request => request.id));
const shown = useAcceptanceBundleToShow(ids, statementLocale);
const accept = useAcceptBundle();
const opened = ref<ReadonlySet<string>>(new Set());

const nameOf = (item: AcceptanceToShow) => item.request.title || typeLabel(item.request.type, label);
const panelId = (item: AcceptanceToShow) => `huvela-bundle-text-${item.request.id}`;

function toggle(item: AcceptanceToShow) {
  const next = new Set(opened.value);
  if (next.has(item.request.id)) next.delete(item.request.id);
  else next.add(item.request.id);
  opened.value = next;
}

async function onAccept(data: BundleToShow) {
  const ok = await confirm({
    title: t('huvela.acceptance.bundle.confirm.title', data.items.length),
    description: t('huvela.acceptance.ceremony.confirm'),
    confirmLabel: t('huvela.acceptance.bundle.confirm.submit'),
    icon: 'i-lucide-signature',
  });
  if (!ok) return;
  const done = await accept.run({ acceptanceIds: ids.value, hash: data.hash, locale: data.locale, confirmed: true });
  if (done) emit('accepted', done);
}
</script>

<template>
  <section
    class="flex flex-col gap-4"
    :aria-label="t('huvela.acceptance.ceremony.title')"
  >
    <div class="flex flex-col gap-1">
      <h2 class="font-heading text-lg font-medium text-highlighted">
        {{ t('huvela.acceptance.ceremony.title') }}
      </h2>
      <p class="text-sm text-muted">
        {{ t('huvela.acceptance.ceremony.intro') }}
      </p>
    </div>
    <HuvelaRegion :query="shown">
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <ol
            role="list"
            class="grid grid-cols-1 gap-3"
          >
            <li
              v-for="(item, index) in data.items"
              :key="item.request.id"
              class="flex flex-col gap-3 rounded-md border border-default bg-default p-4"
            >
              <div class="flex flex-col gap-3 @3xl:flex-row @3xl:items-start">
                <div class="flex min-w-0 flex-1 flex-col gap-1">
                  <h3 class="font-heading text-base font-medium text-highlighted">
                    {{ t('huvela.acceptance.ceremony.item', { index: index + 1, count: data.items.length, name: nameOf(item) }) }}
                  </h3>
                  <p class="text-sm text-muted">
                    {{ t(`huvela.acceptance.levels.${item.request.level}`) }}
                  </p>
                </div>
                <UButton
                  v-if="item.content.kind === 'html'"
                  :label="opened.has(item.request.id) ? t('huvela.acceptance.bundle.hide_text') : t('huvela.acceptance.bundle.show_text')"
                  :aria-expanded="opened.has(item.request.id)"
                  :aria-controls="panelId(item)"
                  :icon="opened.has(item.request.id) ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
                  color="neutral"
                  variant="outline"
                  class="min-h-16 justify-center @3xl:min-h-0"
                  @click="toggle(item)"
                />
                <UButton
                  v-else
                  :label="t('huvela.acceptance.dialog.open_file', { file: item.content.fileName })"
                  :to="item.content.link.url"
                  icon="i-lucide-download"
                  color="neutral"
                  variant="outline"
                  external
                  class="min-h-16 justify-center @3xl:min-h-0"
                />
              </div>
              <iframe
                v-if="item.content.kind === 'html' && opened.has(item.request.id)"
                :id="panelId(item)"
                :srcdoc="item.content.html"
                :title="t('huvela.acceptance.dialog.text_frame', { name: nameOf(item) })"
                sandbox=""
                referrerpolicy="no-referrer"
                class="h-[60dvh] w-full rounded-md border border-default bg-default"
              />
              <p
                v-if="item.request.agreedValue"
                class="text-sm"
              >
                {{ t('huvela.acceptance.dialog.agreed_value', { value: item.request.agreedValue }) }}
              </p>
              <p class="text-sm">
                {{ item.statement }}
              </p>
            </li>
          </ol>
          <UAlert
            v-if="data.items.some((item) => !item.builtIn)"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            :title="t('huvela.acceptance.ceremony.provider_needed')"
          />
          <div class="sticky bottom-0 z-10 flex flex-col gap-3 border-t border-default bg-default py-3 @3xl:flex-row @3xl:items-center">
            <p class="min-w-0 flex-1 text-sm text-muted">
              {{ t('huvela.acceptance.ceremony.evidence_note') }}
            </p>
            <p
              v-if="accept.message"
              class="text-sm text-error"
              role="alert"
            >
              {{ accept.message }}
            </p>
            <UButton
              :label="t('huvela.acceptance.bundle.action', data.items.length)"
              :loading="accept.pending"
              :disabled="data.items.some((item) => !item.builtIn)"
              icon="i-lucide-signature"
              color="primary"
              class="min-h-16 justify-center @3xl:min-h-0"
              @click="onAccept(data)"
            />
          </div>
        </div>
      </template>
    </HuvelaRegion>
  </section>
</template>
