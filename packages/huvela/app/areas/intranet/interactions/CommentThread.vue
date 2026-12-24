<script setup lang="ts">
import { PersonAvatar } from '../../../kernel/people-port';
/**
 * The comments of a post or an announcement: top-level comments in the order they were written,
 * each with its replies (one level), the reactions as counts, and the people named. A deleted,
 * erased or removed comment keeps its place as a line that says so (a removal with its reason); its
 * author sees their own deleted comment with "Restore" for 30 days, and their removed one with
 * "Appeal". Every other comment can be reported. The composer sits at the end, with up to four
 * images or files; replying opens one under the comment. The first comment asks for the guidelines.
 * A comment's images and files sit under its text.
 */
import { imansSanitizeRichText } from '@imans/shell/app/utils/richText';
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import AttachmentGallery from '../publications/AttachmentGallery.vue';
import AttachmentPicker from '../publications/AttachmentPicker.vue';
import SensitiveTextPrompt from '../publications/SensitiveTextPrompt.vue';
import { ATTACHMENT_LIMITS, type PickedAttachment, attachmentInputs } from '../publications/attachments';
import { bylineName } from '../publications/labels';
import type { PersonLabel } from '../publications/types';
import AppealSlideover from '../moderation/AppealSlideover.vue';
import ReportSlideover from '../moderation/ReportSlideover.vue';
import GuidelinesSlideover from './GuidelinesSlideover.vue';
import MentionPicker from './MentionPicker.vue';
import ReactionBar from './ReactionBar.vue';
import { useInteractionCommands, useThread } from './queries';
import { type CommentView, type TargetRef, guidelinesFailure } from './types';

const props = defineProps<{ publicationId: string }>();
const { t } = useI18n();
const format = useTimeFormat();
const thread = useThread(() => props.publicationId);
const commands = useInteractionCommands();

const body = ref('');
const mentions = ref<PersonLabel[]>([]);
const files = ref<PickedAttachment[]>([]);
const replyTo = ref<string | null>(null);
const replyBody = ref('');
const error = ref<string | null>(null);
const asking = ref(false);
const pendingSend = ref<'comment' | 'reply' | null>(null);
const reporting = ref(false);
const reportTarget = ref<TargetRef | null>(null);
const appealing = ref(false);
const appealOf = ref<CommentView | null>(null);

const roots = computed(() => (thread.data?.comments ?? []).filter(item => item.parentId === null));
const repliesOf = (id: string) => (thread.data?.comments ?? []).filter(item => item.parentId === id);
const isEmpty = (html: string) => html.replace(/<[^>]*>/g, '').trim() === '';
const shown = (html: string | null) => (html ? imansSanitizeRichText(html) : '');

function tombstone(item: CommentView): string | null {
  switch (item.state) {
    case 'deleted_by_author':
      return item.mine ? t('huvela.intranet.interactions.thread.deleted_mine') : t('huvela.intranet.interactions.thread.deleted');
    case 'erased':
      return t('huvela.intranet.interactions.thread.erased');
    case 'removed':
      return item.removalReason ? t('huvela.intranet.interactions.thread.removed_with_reason', { reason: item.removalReason }) : t('huvela.intranet.interactions.thread.removed');
    case 'hidden':
      return t('huvela.intranet.interactions.thread.hidden');
    case 'held':
      return t('huvela.intranet.interactions.thread.held');
    default:
      return null;
  }
}

async function send(kind: 'comment' | 'reply') {
  error.value = null;
  const reply = kind === 'reply';
  const saved = await commands.comment.run({
    publicationId: props.publicationId,
    parentId: reply ? replyTo.value : null,
    bodyHtml: reply ? replyBody.value : body.value,
    mentions: reply ? [] : mentions.value.map(person => person.personId),
    attachments: reply ? null : attachmentInputs(files.value),
  });
  if (!saved) {
    if (guidelinesFailure(commands.comment.failure)) {
      pendingSend.value = kind;
      asking.value = true;
      return;
    }
    error.value = commands.comment.message ?? null;
    return;
  }
  if (reply) {
    replyBody.value = '';
    replyTo.value = null;
  }
  else {
    body.value = '';
    mentions.value = [];
    files.value = [];
  }
  await thread.refresh();
}

async function afterGuidelines() {
  const kind = pendingSend.value;
  pendingSend.value = null;
  await thread.refresh();
  if (kind) await send(kind);
}

async function toggleOwn(item: CommentView) {
  error.value = null;
  const command = item.state === 'deleted_by_author' ? commands.restoreOwn : commands.deleteOwn;
  const done = await command.run({ kind: 'comment', id: item.id }, { expectedVersion: item.version });
  if (!done) {
    error.value = command.message ?? null;
    return;
  }
  await thread.refresh();
}

function openReport(item: CommentView) {
  reportTarget.value = { kind: 'comment', id: item.id };
  reporting.value = true;
}

function openAppeal(item: CommentView) {
  appealOf.value = item;
  appealing.value = true;
}
</script>

<template>
  <section
    class="flex flex-col gap-4"
    :aria-label="t('huvela.intranet.interactions.thread.title')"
  >
    <ImansSectionHeader :title="t('huvela.intranet.interactions.thread.title')" />
    <HuvelaRegion
      :query="thread"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <p
            v-if="data.comments.length === 0"
            class="text-sm text-muted"
          >
            {{ data.commentsOpen ? t('huvela.intranet.interactions.thread.none') : t('huvela.intranet.interactions.thread.closed') }}
          </p>
          <ul class="flex flex-col gap-4">
            <li
              v-for="item in roots"
              :key="item.id"
              class="flex flex-col gap-3"
            >
              <template
                v-for="entry in [item, ...repliesOf(item.id)]"
                :key="entry.id"
              >
                <article
                  class="flex flex-col gap-2 rounded-md border border-default p-3"
                  :class="entry.parentId ? 'ms-6' : ''"
                >
                  <p class="text-sm text-muted">
                    <PersonAvatar
                      v-if="entry.author?.standing === 'current' && entry.author.name"
                      :person-id="entry.author.personId"
                      :name="entry.author.name"
                      size="xs"
                      class="me-2 align-middle"
                      aria-hidden="true"
                    />
                    <span class="font-medium text-highlighted">{{ bylineName(entry.author, t) ?? t('huvela.intranet.interactions.thread.nobody') }}</span>
                    · {{ format.instant(entry.postedAt, { dateStyle: 'medium', timeStyle: 'short' }) }}
                    <template v-if="entry.edited">
                      · {{ t('huvela.intranet.interactions.thread.edited') }}
                    </template>
                  </p>
                  <p
                    v-if="tombstone(entry)"
                    class="text-sm text-muted italic"
                  >
                    {{ tombstone(entry) }}
                  </p>
                  <!-- eslint-disable-next-line vue/no-v-html -- sanitized with the App Shell's allow-list, on the server and here -->
                  <div
                    v-if="entry.bodyHtml"
                    class="flex flex-col gap-2 text-sm"
                    v-html="shown(entry.bodyHtml)"
                  />
                  <AttachmentGallery
                    :attachments="entry.attachments"
                    :reportable="!entry.mine && entry.state === 'visible'"
                    :decisions="entry.attachmentDecisions"
                    @changed="thread.refresh()"
                  />
                  <p
                    v-if="entry.mentions.length > 0"
                    class="flex flex-wrap gap-1 text-sm"
                  >
                    <template
                      v-for="mention in entry.mentions"
                      :key="mention.person.personId"
                    >
                      <UBadge
                        v-if="mention.chip"
                        icon="i-lucide-at-sign"
                        color="neutral"
                        variant="subtle"
                        :label="bylineName(mention.person, t) ?? ''"
                      />
                      <span v-else>@{{ bylineName(mention.person, t) }}</span>
                    </template>
                  </p>
                  <ReactionBar
                    v-if="entry.state === 'visible'"
                    :target="{ kind: 'comment', id: entry.id }"
                    :summary="entry.reactions"
                  />
                  <div class="flex flex-wrap gap-2">
                    <UButton
                      v-if="entry.parentId === null && entry.state === 'visible' && data.canComment"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide-reply"
                      :label="t('huvela.intranet.interactions.thread.reply')"
                      @click="replyTo = replyTo === entry.id ? null : entry.id"
                    />
                    <UButton
                      v-if="entry.mine && (entry.state === 'visible' || entry.state === 'held' || entry.state === 'deleted_by_author')"
                      color="neutral"
                      variant="ghost"
                      :icon="entry.state === 'deleted_by_author' ? 'i-lucide-undo-2' : 'i-lucide-trash-2'"
                      :label="entry.state === 'deleted_by_author' ? t('huvela.intranet.interactions.own.restore') : t('huvela.intranet.interactions.own.delete')"
                      @click="toggleOwn(entry)"
                    />
                    <UButton
                      v-if="entry.mine && entry.appeal?.canAppeal"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide-scale"
                      :label="t('huvela.intranet.moderation.appeal.open')"
                      @click="openAppeal(entry)"
                    />
                    <span
                      v-if="entry.mine && entry.appeal?.appealed"
                      class="text-sm text-muted"
                    >{{ t('huvela.intranet.moderation.appeal.pending') }}</span>
                    <UButton
                      v-if="!entry.mine && entry.state === 'visible'"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide-flag"
                      :label="t('huvela.intranet.moderation.report.open')"
                      @click="openReport(entry)"
                    />
                  </div>
                </article>
                <div
                  v-if="entry.parentId === null && replyTo === entry.id"
                  class="ms-6 flex flex-col gap-2"
                >
                  <ImansRichText
                    v-model="replyBody"
                    :max-length="2000"
                    :min-rows="2"
                    :aria-label="t('huvela.intranet.interactions.thread.reply_label')"
                  />
                  <SensitiveTextPrompt :texts="[replyBody]" />
                  <UButton
                    class="self-start"
                    icon="i-lucide-send"
                    :label="t('huvela.intranet.interactions.thread.send_reply')"
                    :loading="commands.comment.pending"
                    :disabled="isEmpty(replyBody)"
                    @click="send('reply')"
                  />
                </div>
              </template>
            </li>
          </ul>
          <ImansFormError
            v-if="error"
            :message="error"
          />
          <div
            v-if="data.canComment"
            class="flex flex-col gap-2"
          >
            <ImansRichText
              v-model="body"
              :max-length="2000"
              :min-rows="2"
              :aria-label="t('huvela.intranet.interactions.thread.comment_label')"
              :placeholder="t('huvela.intranet.interactions.thread.placeholder')"
            />
            <SensitiveTextPrompt :texts="[body]" />
            <MentionPicker
              v-model="mentions"
              :publication-id="publicationId"
            />
            <AttachmentPicker
              v-model="files"
              :max="ATTACHMENT_LIMITS.perComment"
              images-notice
            />
            <UButton
              class="self-start"
              icon="i-lucide-send"
              :label="t('huvela.intranet.interactions.thread.send')"
              :loading="commands.comment.pending"
              :disabled="isEmpty(body)"
              @click="send('comment')"
            />
          </div>
        </div>
      </template>
    </HuvelaRegion>
    <GuidelinesSlideover
      v-model:open="asking"
      @confirmed="afterGuidelines"
    />
    <ReportSlideover
      v-model:open="reporting"
      :target="reportTarget"
      @reported="thread.refresh()"
    />
    <AppealSlideover
      v-if="appealOf?.appeal"
      v-model:open="appealing"
      :case-id="appealOf.appeal.caseId"
      :version="appealOf.appeal.version"
      :reason="appealOf.removalReason"
      @appealed="thread.refresh()"
    />
  </section>
</template>
