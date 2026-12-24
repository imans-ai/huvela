<script setup lang="ts">
/**
 * The images and files of a Publication or a comment as a reader sees them: the images as a gallery
 * (never inline in the text), each with its alternative text, and the files as a list with a
 * download button that asks for a short-lived link when pressed. An image the reader can no longer
 * see shows its place with a dash and a reason, never a broken picture. On a card the gallery shows
 * thumbnails in a row; on the page, display images in a grid that is one column on a phone.
 */
import { computed, ref, watch } from 'vue';
import { useScreensFetch } from '../../../kernel/screens';
import AppealSlideover from '../moderation/AppealSlideover.vue';
import ReportSlideover from '../moderation/ReportSlideover.vue';
import type { AuthorCaseView, ReportTarget } from '../moderation/types';
import { type AttachmentView, type ReadLinkView, sizeLabel } from './attachments';

const props = withDefaults(defineProps<{
  attachments: readonly AttachmentView[];
  /** A card shows at most four thumbnails and no files list. */
  compact?: boolean;
  reportable?: boolean;
  decisions?: readonly AuthorCaseView[];
}>(), { compact: false, reportable: false, decisions: () => [] });
const emit = defineEmits<{ changed: [] }>();

const { t, locale } = useI18n();
const fetcher = useScreensFetch();
const failed = ref(false);
const opening = ref<string | null>(null);
const reporting = ref(false);
const reportTarget = ref<ReportTarget | null>(null);
const objecting = ref(false);
const appealing = ref(false);
const appealCase = ref<AuthorCaseView | null>(null);

function reportFile(item: AttachmentView, asObjection = false) {
  reportTarget.value = { kind: 'attachment', id: item.documentId };
  objecting.value = asObjection;
  reporting.value = true;
}

function appealFile(item: AuthorCaseView) {
  appealCase.value = item;
  appealing.value = true;
}

const images = computed(() => props.attachments.filter(item => item.kind === 'image'));
const shown = computed(() => (props.compact ? images.value.slice(0, 4) : images.value));
const more = computed(() => images.value.length - shown.value.length);
const files = computed(() => props.attachments.filter(item => item.kind === 'file'));
const viewable = computed(() => images.value.filter(item => item.image !== null));
const activeId = ref<string | null>(null);
const activeIndex = computed(() => viewable.value.findIndex(item => item.id === activeId.value));
const active = computed(() => viewable.value[activeIndex.value]);
const displayUrl = ref<string | null>(null);
const imagePending = ref(false);
let opener: HTMLButtonElement | null = null;

function openImage(item: AttachmentView, event: MouseEvent) {
  opener = event.currentTarget as HTMLButtonElement;
  activeId.value = item.id;
}

function restoreFocus(event: Event) {
  event.preventDefault();
  opener?.focus();
  opener = null;
}

function step(direction: -1 | 1) {
  const next = viewable.value[activeIndex.value + direction];
  if (active.value && next) activeId.value = next.id;
}

function navigate(event: KeyboardEvent) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  step(event.key === 'ArrowLeft' ? -1 : 1);
}

const viewerContent = { onCloseAutoFocus: restoreFocus, onKeydown: navigate };

watch(() => active.value?.id, async (id, _, onCleanup) => {
  displayUrl.value = null;
  imagePending.value = Boolean(id);
  if (!id) {
    activeId.value = null;
    return;
  }
  let current = true;
  onCleanup(() => {
    current = false;
  });
  try {
    const links = await fetcher('/api/huvela/ui/intranet/attachments/links', { query: { ids: id, rendition: 'display' } }) as Record<string, ReadLinkView>;
    if (current) displayUrl.value = links[id]?.url ?? null;
  }
  catch {
    // Missing or refused links use the same unavailable state.
  }
  finally {
    if (current) imagePending.value = false;
  }
});

async function download(item: AttachmentView) {
  failed.value = false;
  opening.value = item.id;
  try {
    const links = await fetcher('/api/huvela/ui/intranet/attachments/links', { query: { ids: item.id } }) as Record<string, ReadLinkView>;
    const link = links[item.id];
    if (link) window.open(link.url, '_blank', 'noopener');
    else failed.value = true;
  }
  catch {
    failed.value = true;
  }
  finally {
    opening.value = null;
  }
}
</script>

<template>
  <div
    v-if="attachments.length > 0 || decisions.length > 0 || reporting || appealing"
    class="flex flex-col gap-3"
  >
    <ul
      v-if="shown.length > 0"
      :class="compact ? 'grid grid-cols-4 gap-2' : 'grid grid-cols-1 gap-3 @3xl:grid-cols-2'"
      :aria-label="t('huvela.intranet.publications.attachments.gallery')"
    >
      <li
        v-for="item in shown"
        :key="item.id"
        class="flex flex-col gap-1"
      >
        <UButton
          v-if="!compact && item.image"
          type="button"
          color="neutral"
          variant="ghost"
          class="w-full p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          aria-haspopup="dialog"
          :aria-label="`${t('huvela.intranet.publications.attachments.open_image', { name: item.altText || item.fileName })} · ${t('huvela.intranet.publications.attachments.image_position', { current: viewable.indexOf(item) + 1, total: viewable.length })}`"
          @click="openImage(item, $event)"
        >
          <img
            :src="item.image.url"
            :alt="item.altText ?? ''"
            loading="lazy"
            class="aspect-video w-full rounded-md bg-elevated object-cover"
          >
        </UButton>
        <img
          v-else-if="item.image"
          :src="item.image.url"
          :alt="item.altText ?? ''"
          loading="lazy"
          class="aspect-video w-full rounded-md bg-elevated object-cover"
        >
        <span
          v-else
          class="flex aspect-video w-full items-center justify-center rounded-md bg-elevated text-sm text-muted"
          :title="t('huvela.intranet.publications.attachments.unavailable')"
        >—</span>
        <span
          v-if="!compact && item.altText"
          class="text-sm text-muted"
        >{{ item.altText }}</span>
        <UButton
          v-if="!compact && reportable && item.image"
          class="self-start"
          color="neutral"
          variant="ghost"
          icon="i-lucide-flag"
          :label="t('huvela.intranet.moderation.attachments.report')"
          :aria-label="t('huvela.intranet.moderation.attachments.report_named', { name: item.fileName })"
          @click="reportFile(item)"
        />
        <UButton
          v-if="!compact && reportable && item.image"
          class="self-start"
          color="neutral"
          variant="ghost"
          icon="i-lucide-image-off"
          :label="t('huvela.intranet.publications.image_policy.object')"
          :aria-label="t('huvela.intranet.publications.image_policy.object_named', { name: item.altText || item.fileName })"
          @click="reportFile(item, true)"
        />
      </li>
    </ul>
    <UModal
      v-if="!compact"
      :open="Boolean(active)"
      :title="t('huvela.intranet.publications.attachments.gallery')"
      :content="viewerContent"
      :ui="{ content: 'sm:max-w-4xl' }"
      @update:open="(value) => { if (!value) activeId = null; }"
    >
      <template #body>
        <div
          v-if="active"
          class="flex flex-col gap-3"
        >
          <img
            v-if="displayUrl"
            :src="displayUrl"
            :alt="active.altText ?? ''"
            class="max-h-[60dvh] w-full rounded-md bg-elevated object-contain"
            @error="displayUrl = null"
          >
          <USkeleton
            v-else-if="imagePending"
            class="aspect-video w-full"
          />
          <p
            v-else
            role="status"
            class="text-sm text-muted"
          >
            {{ t('huvela.intranet.publications.attachments.unavailable') }}
          </p>
          <p
            aria-live="polite"
            class="text-sm text-muted"
          >
            {{ t('huvela.intranet.publications.attachments.image_position', { current: activeIndex + 1, total: viewable.length }) }} · {{ active.altText || active.fileName }}
          </p>
          <div class="flex flex-wrap justify-between gap-2">
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-chevron-left"
              :label="t('huvela.intranet.publications.attachments.previous_image')"
              :disabled="activeIndex === 0"
              @click="step(-1)"
            />
            <UButton
              color="neutral"
              variant="outline"
              trailing-icon="i-lucide-chevron-right"
              :label="t('huvela.intranet.publications.attachments.next_image')"
              :disabled="activeIndex === viewable.length - 1"
              @click="step(1)"
            />
          </div>
        </div>
      </template>
    </UModal>
    <p
      v-if="more > 0"
      class="text-sm text-muted"
    >
      {{ t('huvela.intranet.publications.attachments.more_images', { count: more }, more) }}
    </p>
    <p
      v-if="compact && files.length > 0"
      class="flex items-center gap-2 text-sm text-muted"
    >
      <UIcon
        name="i-lucide-paperclip"
        class="size-4"
      />
      {{ t('huvela.intranet.publications.attachments.files_count', { count: files.length }, files.length) }}
    </p>
    <ul
      v-if="!compact && files.length > 0"
      class="flex flex-col gap-2"
    >
      <li
        v-for="item in files"
        :key="item.id"
        class="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-md border border-default p-3"
      >
        <span class="flex items-center gap-2 text-sm">
          <UIcon
            name="i-lucide-file-text"
            class="size-5 text-muted"
          />
          {{ item.fileName }}
          <span class="text-muted">· {{ sizeLabel(item.sizeBytes, locale) }}</span>
        </span>
        <div class="flex flex-wrap gap-2">
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-download"
            :label="t('huvela.intranet.publications.attachments.download')"
            :loading="opening === item.id"
            @click="download(item)"
          />
          <UButton
            v-if="reportable"
            color="neutral"
            variant="ghost"
            icon="i-lucide-flag"
            :label="t('huvela.intranet.moderation.attachments.report')"
            :aria-label="t('huvela.intranet.moderation.attachments.report_named', { name: item.fileName })"
            @click="reportFile(item)"
          />
        </div>
      </li>
    </ul>
    <ImansFormError
      v-if="failed"
      :message="t('huvela.intranet.publications.attachments.download_failed')"
    />
    <div
      v-for="item in decisions.filter(decision => decision.outcome === 'remove' || decision.outcome === 'uphold')"
      :key="item.caseId"
      class="flex flex-col gap-2 rounded-md border border-default p-3"
    >
      <p class="text-sm text-muted">
        {{ t('huvela.intranet.moderation.attachments.removed') }}
      </p>
      <p
        v-if="item.reason"
        class="text-sm"
      >
        {{ item.reason }}
      </p>
      <UButton
        v-if="item.canAppeal"
        class="self-start"
        color="neutral"
        variant="outline"
        :label="t('huvela.intranet.moderation.attachments.appeal')"
        @click="appealFile(item)"
      />
    </div>
    <ReportSlideover
      v-if="reportTarget"
      v-model:open="reporting"
      :target="reportTarget"
      :initial-reason="objecting ? 'my_image' : undefined"
      @reported="emit('changed')"
    />
    <AppealSlideover
      v-if="appealCase"
      v-model:open="appealing"
      :case-id="appealCase.caseId"
      :version="appealCase.version"
      :reason="appealCase.reason"
      @appealed="emit('changed')"
    />
  </div>
</template>
