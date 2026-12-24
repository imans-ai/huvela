<script setup lang="ts">
/**
 * The Notice Screen (`/huvela/screen`): the common-area announcements of the screen's Audience in
 * large type, one at a time, each for the screen's rotation, with the list of every announcement on
 * screen below it (the list twin). It identifies nobody and shows no names, counts, comments or
 * people's images. Previous and Next step by hand (and the arrow keys); the feed is read again
 * every few minutes. No animation: an announcement replaces the last at once.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { imansSanitizeRichText } from '@imans/shell/app/utils/richText';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { useScreenFeed } from './queries';
import { SCREEN_REFRESH_SECONDS, keepIndex, stepIndex } from './rotation';

const { t } = useI18n();
const format = useTimeFormat();
const feed = useScreenFeed();

const index = ref(0);
const items = computed(() => feed.data?.items ?? []);
const current = computed(() => items.value[index.value] ?? null);
const currentId = ref<string | null>(null);

watch(items, (next) => {
  index.value = keepIndex(next.map(item => item.id), currentId.value);
});
watch(current, (item) => {
  currentId.value = item?.id ?? null;
});

function step(direction: 1 | -1) {
  index.value = stepIndex(index.value, items.value.length, direction);
}

let rotation: ReturnType<typeof setInterval> | null = null;
let refresh: ReturnType<typeof setInterval> | null = null;

function rotate() {
  if (rotation) clearInterval(rotation);
  const seconds = feed.data?.screen.rotationSeconds ?? 20;
  rotation = setInterval(() => step(1), seconds * 1000);
}

function onKey(event: KeyboardEvent) {
  if (event.key === 'ArrowRight') step(1);
  if (event.key === 'ArrowLeft') step(-1);
}

watch(() => feed.data?.screen.rotationSeconds, () => rotate());

onMounted(() => {
  rotate();
  refresh = setInterval(() => {
    void feed.refresh();
  }, SCREEN_REFRESH_SECONDS * 1000);
  window.addEventListener('keydown', onKey);
});

onBeforeUnmount(() => {
  if (rotation) clearInterval(rotation);
  if (refresh) clearInterval(refresh);
  window.removeEventListener('keydown', onKey);
});
</script>

<template>
  <HuvelaRegion
    :query="feed"
    :empty="{ icon: 'i-lucide-monitor', title: t('huvela.intranet.screens.notice.empty_title'), description: t('huvela.intranet.screens.notice.empty_description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-8">
        <article
          v-if="current"
          class="flex flex-col gap-6 rounded-lg border border-default bg-default p-8"
          aria-live="polite"
        >
          <header class="flex flex-col gap-3">
            <UBadge
              v-if="current.priority === 'important'"
              class="self-start"
              color="warning"
              variant="subtle"
              size="lg"
              icon="i-lucide-triangle-alert"
              :label="t('huvela.intranet.screens.notice.important')"
            />
            <h2 class="font-heading text-4xl font-semibold text-highlighted">
              {{ current.title }}
            </h2>
            <p class="text-xl text-muted">
              {{ t('huvela.intranet.screens.notice.meta', { issuer: current.issuer ?? '—', date: format.date(current.publishedOn, { dateStyle: 'long' }) }) }}
            </p>
          </header>
          <!-- eslint-disable-next-line vue/no-v-html -- sanitized with the App Shell's allow-list, on the server and here -->
          <div
            class="flex flex-col gap-4 text-2xl leading-relaxed"
            v-html="imansSanitizeRichText(current.bodyHtml)"
          />
          <footer class="flex flex-wrap items-center justify-between gap-4">
            <p class="text-lg text-muted">
              {{ t('huvela.intranet.screens.notice.position', { current: index + 1, total: data.items.length }) }}
            </p>
            <div
              v-if="data.items.length > 1"
              class="flex gap-2"
            >
              <UButton
                variant="outline"
                color="neutral"
                icon="i-lucide-chevron-left"
                :label="t('huvela.intranet.screens.notice.previous')"
                @click="step(-1)"
              />
              <UButton
                variant="outline"
                color="neutral"
                trailing-icon="i-lucide-chevron-right"
                :label="t('huvela.intranet.screens.notice.next')"
                @click="step(1)"
              />
            </div>
          </footer>
        </article>
        <section
          v-if="data.items.length > 1"
          class="flex flex-col gap-3"
          :aria-label="t('huvela.intranet.screens.notice.all')"
        >
          <ImansSectionHeader :title="t('huvela.intranet.screens.notice.all')" />
          <ol class="flex flex-col gap-2">
            <li
              v-for="(item, position) in data.items"
              :key="item.id"
            >
              <UButton
                block
                variant="ghost"
                color="neutral"
                class="justify-start text-xl"
                :icon="position === index ? 'i-lucide-circle-dot' : 'i-lucide-circle'"
                :aria-current="position === index ? 'true' : undefined"
                :label="item.title"
                @click="index = position"
              />
            </li>
          </ol>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
