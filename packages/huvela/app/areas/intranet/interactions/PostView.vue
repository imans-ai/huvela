<script setup lang="ts">
import { PersonAvatar } from '../../../kernel/people-port';
/**
 * One post as a reader sees it: who wrote it and when, "edited" after a revision, the text, the
 * people it names, and its reactions. Its author edits it, deletes it (restorable for 30 days, said
 * with the date) and, after a removal, appeals once. A post held for review or hidden is shown to
 * its author with a line that says so. Others report it. Its images and files sit below the text;
 * an edit keeps them.
 */
import { imansSanitizeRichText } from '@imans/shell/app/utils/richText';
import { computed, ref } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import AttachmentGallery from '../publications/AttachmentGallery.vue';
import { bylineName, spaceName } from '../publications/labels';
import type { PublicationView } from '../publications/types';
import AppealSlideover from '../moderation/AppealSlideover.vue';
import ReportSlideover from '../moderation/ReportSlideover.vue';
import SensitiveTextPrompt from '../publications/SensitiveTextPrompt.vue';
import GuidelinesSlideover from './GuidelinesSlideover.vue';
import ReactionBar from './ReactionBar.vue';
import { useEditCommands, useInteractionCommands } from './queries';
import { guidelinesFailure } from './types';

const props = defineProps<{ publication: PublicationView }>();
const emit = defineEmits<{ changed: [] }>();
const { t, locale } = useI18n();
const format = useTimeFormat();
const commands = useInteractionCommands();
const edits = useEditCommands(() => props.publication.id);
const editing = ref(false);
const draft = ref('');
const error = ref<string | null>(null);
const asking = ref(false);
const reporting = ref(false);
const appealing = ref(false);

const post = computed(() => props.publication.post);
const body = computed(() => imansSanitizeRichText(props.publication.bodyHtml));
const meta = computed(() => [
  bylineName(props.publication.byline, t) ?? t('huvela.intranet.interactions.thread.nobody'),
  spaceName(props.publication.space, t),
  format.instant(props.publication.publishedAt, { dateStyle: 'long', timeStyle: 'short' }),
  props.publication.versionNumber > 1 ? t('huvela.intranet.interactions.thread.edited') : null,
].filter((part): part is string => Boolean(part)).join(' · '));

function startEdit() {
  draft.value = props.publication.bodyHtml;
  editing.value = true;
}

async function save() {
  error.value = null;
  const done = await edits.post.run({ bodyHtml: draft.value, locale: locale.value }, { expectedVersion: props.publication.version });
  if (!done) {
    if (guidelinesFailure(edits.post.failure)) {
      asking.value = true;
      return;
    }
    error.value = edits.post.message ?? null;
    return;
  }
  editing.value = false;
  emit('changed');
}

async function toggleOwn() {
  error.value = null;
  const command = post.value?.deleted ? commands.restoreOwn : commands.deleteOwn;
  const done = await command.run({ kind: 'publication', id: props.publication.id }, { expectedVersion: props.publication.version });
  if (!done) {
    error.value = command.message ?? null;
    return;
  }
  emit('changed');
}
</script>

<template>
  <article class="flex flex-col gap-4">
    <p class="flex items-center gap-2 text-sm text-muted">
      <PersonAvatar
        v-if="publication.byline?.standing === 'current' && publication.byline.name"
        :person-id="publication.byline.personId"
        :name="publication.byline.name"
        size="xs"
        aria-hidden="true"
      />
      {{ meta }}
    </p>
    <UAlert
      v-if="post?.deleted && post.restorableUntil"
      color="neutral"
      variant="subtle"
      icon="i-lucide-trash-2"
      :title="t('huvela.intranet.interactions.post.deleted', { date: format.instant(post.restorableUntil, { dateStyle: 'long' }) })"
    />
    <UAlert
      v-else-if="post?.moderation?.reason"
      color="warning"
      variant="subtle"
      icon="i-lucide-shield-alert"
      :title="t('huvela.intranet.interactions.post.removed', { reason: post.moderation.reason })"
      :description="post.moderation.appealed ? t('huvela.intranet.moderation.appeal.pending') : undefined"
    />
    <UAlert
      v-else-if="publication.flagged"
      color="info"
      variant="subtle"
      icon="i-lucide-hourglass"
      :title="t('huvela.intranet.interactions.post.flagged')"
    />
    <template v-if="editing">
      <ImansRichText
        v-model="draft"
        :max-length="5000"
        :aria-label="t('huvela.intranet.interactions.post.edit_label')"
      />
      <SensitiveTextPrompt :texts="[draft]" />
      <div class="flex flex-wrap gap-2">
        <UButton
          icon="i-lucide-check"
          :label="t('huvela.intranet.interactions.post.save')"
          :loading="edits.post.pending"
          @click="save"
        />
        <UButton
          color="neutral"
          variant="outline"
          :label="t('huvela.intranet.interactions.post.cancel')"
          @click="editing = false"
        />
      </div>
    </template>
    <template v-else>
      <p
        v-if="post?.erased"
        class="text-sm text-muted italic"
      >
        {{ t('huvela.intranet.interactions.thread.erased') }}
      </p>
      <!-- eslint-disable-next-line vue/no-v-html -- sanitized with the App Shell's allow-list, on the server and here -->
      <div
        v-else
        class="flex flex-col gap-3"
        v-html="body"
      />
    </template>
    <AttachmentGallery
      v-if="!post?.erased"
      :attachments="publication.attachments"
      :reportable="publication.canReportAttachments"
      :decisions="publication.attachmentDecisions"
      @changed="emit('changed')"
    />
    <ImansFormError
      v-if="error"
      :message="error"
    />
    <ReactionBar
      v-if="!publication.readOnlySpace && !post?.deleted && !publication.flagged"
      :target="{ kind: 'publication', id: publication.id }"
      :summary="publication.reactions"
    />
    <div class="flex flex-wrap gap-2">
      <UButton
        v-if="publication.canEdit && !editing"
        color="neutral"
        variant="outline"
        icon="i-lucide-pencil"
        :label="t('huvela.intranet.interactions.post.edit')"
        @click="startEdit"
      />
      <UButton
        v-if="post?.mine && !post.erased"
        color="neutral"
        variant="outline"
        :icon="post.deleted ? 'i-lucide-undo-2' : 'i-lucide-trash-2'"
        :label="post.deleted ? t('huvela.intranet.interactions.own.restore') : t('huvela.intranet.interactions.own.delete')"
        :loading="commands.deleteOwn.pending || commands.restoreOwn.pending"
        @click="toggleOwn"
      />
      <UButton
        v-if="post?.mine && post.moderation?.canAppeal"
        color="neutral"
        variant="outline"
        icon="i-lucide-scale"
        :label="t('huvela.intranet.moderation.appeal.open')"
        @click="appealing = true"
      />
      <UButton
        v-if="!publication.readOnlySpace && post && !post.mine"
        color="neutral"
        variant="outline"
        icon="i-lucide-flag"
        :label="t('huvela.intranet.moderation.report.open')"
        @click="reporting = true"
      />
    </div>
    <GuidelinesSlideover
      v-model:open="asking"
      @confirmed="save"
    />
    <ReportSlideover
      v-model:open="reporting"
      :target="{ kind: 'publication', id: publication.id }"
      @reported="emit('changed')"
    />
    <AppealSlideover
      v-if="post?.moderation"
      v-model:open="appealing"
      :case-id="post.moderation.caseId"
      :version="post.moderation.version"
      :reason="post.moderation.reason"
      @appealed="emit('changed')"
    />
  </article>
</template>
