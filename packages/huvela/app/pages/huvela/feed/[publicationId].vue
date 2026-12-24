<script setup lang="ts">
/**
 * One announcement (`/huvela/feed/[publicationId]`): the reader's view in their language (or the
 * authoritative one, labelled). Whoever may edit it gets a link to the editor. A reader the
 * visibility rule does not let see it gets "not found", whatever exists.
 *
 * The Read Confirmation: opening this page is the only thing that counts as opening the
 * announcement, and it is recorded by the open command once the page shows the body. A reader whose
 * manager and publishing team see whether they opened it gets the notice first: on the card they
 * came from (`?notice=1`), or here on an interstitial before the body, once. The notice also sits
 * at the top of the view, and the confirmation panel keeps "I have read this" in reach.
 *
 * A post is not opened by anyone: its view shows the text, the reactions and the comments, with its
 * author's edit, delete and appeal and everyone else's report. An announcement whose comments are
 * open shows its thread under it, and reactions on both.
 */
import { computed, ref, watch } from 'vue';
import {
  AnnouncementView, CommentThread, ConfirmationNotice, ConfirmationPanel, PollPanel, PostView, type PublicationView, ReactionBar, ReportSlideover, useOpenAnnouncement,
  usePublication,
} from '../../../areas/intranet';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.intranet', to: '/huvela/feed' }, { labelKey: 'huvela.intranet.breadcrumbs.publication' }],
  permission: 'huvela.intranet.view',
});

const { t, locale } = useI18n();
const route = useRoute();
const id = computed(() => String(route.params.publicationId));
const publication = usePublication(id, locale);
const open = useOpenAnnouncement(id);

/** The view the open command returned: the reader's state after this open. */
const opened = ref<PublicationView | null>(null);
/** The reader saw the notice: on the card they came from, or on the interstitial. */
const noticeSeen = ref(route.query.notice === '1');
const openError = ref<string | null>(null);

/** The notice must come first: the reader is asked, the team sees opens, and this version was not opened yet. */
function needsNotice(view: PublicationView): boolean {
  const own = view.readConfirmation;
  return own !== null && own.state === 'pending' && own.shared && !own.opened && !noticeSeen.value;
}

async function record(view: PublicationView) {
  if (view.kind !== 'announcement' || view.readOnlySpace || opened.value?.id === view.id || needsNotice(view)) return;
  openError.value = null;
  const done = await open.run({ locale: locale.value, noticeShown: noticeSeen.value });
  if (!done) {
    openError.value = open.message ?? null;
    return;
  }
  opened.value = done.publication;
}

watch(() => publication.data, (view) => {
  if (view && import.meta.client) void record(view);
}, { immediate: true });

async function continueAfterNotice(view: PublicationView) {
  noticeSeen.value = true;
  await record(view);
}

async function afterConfirm() {
  opened.value = null;
  await publication.refresh();
}

const shown = (view: PublicationView): PublicationView => (opened.value?.id === view.id ? opened.value : view);
const reporting = ref(false);
</script>

<template>
  <ImansPage
    id="huvela-feed-publicationId"
    width="medium"
  >
    <HuvelaRegion
      :query="publication"
      :not-found="{ icon: 'i-lucide-newspaper', title: t('huvela.intranet.publications.reader.not_found_title'), description: t('huvela.intranet.publications.reader.not_found_description') }"
    >
      <template #default="{ data }">
        <div
          v-if="data.kind === 'post'"
          class="flex flex-col gap-6"
        >
          <PostView
            :publication="data"
            @changed="publication.refresh()"
          />
          <CommentThread
            v-if="!data.readOnlySpace && !data.post?.deleted && !data.flagged"
            :publication-id="data.id"
          />
          <PollPanel
            v-if="!data.readOnlySpace && !data.post?.deleted && !data.flagged"
            :key="data.id"
            :publication-id="data.id"
            :can-edit="data.canEdit"
            :can-vote="true"
          />
        </div>
        <div
          v-else-if="needsNotice(data)"
          class="flex flex-col gap-4"
        >
          <h2 class="font-heading text-xl font-semibold text-highlighted">
            {{ data.title }}
          </h2>
          <ConfirmationNotice
            :shared="true"
            :policy-linked="(data.readConfirmation?.policy ?? null) !== null"
          />
          <UButton
            class="self-start"
            icon="i-lucide-arrow-right"
            :loading="open.pending"
            :label="t('huvela.intranet.announcements.notice.continue')"
            @click="continueAfterNotice(data)"
          />
        </div>
        <div
          v-else
          class="flex flex-col gap-4"
        >
          <ConfirmationNotice
            v-if="shown(data).readConfirmation"
            :shared="shown(data).readConfirmation?.shared ?? false"
            :policy-linked="(shown(data).readConfirmation?.policy ?? null) !== null"
          />
          <ImansFormError
            v-if="openError"
            :message="openError"
          />
          <AnnouncementView
            :publication="shown(data)"
            @changed="publication.refresh()"
          />
          <ReactionBar
            v-if="!data.readOnlySpace"
            :target="{ kind: 'publication', id: data.id }"
            :summary="data.reactions"
          />
          <PollPanel
            v-if="!data.readOnlySpace && !data.archived && !data.flagged"
            :key="data.id"
            :publication-id="data.id"
            :can-edit="data.canEdit"
            :can-vote="true"
          />
          <ConfirmationPanel
            v-if="shown(data).readConfirmation"
            :key="`${shown(data).readConfirmation?.requestId}-${shown(data).readConfirmation?.version}`"
            :publication="shown(data)"
            :confirmation="shown(data).readConfirmation!"
            @confirmed="afterConfirm"
          />
          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="data.commonArea"
              color="neutral"
              variant="outline"
              icon="i-lucide-printer"
              :label="t('huvela.intranet.announcements.notice_page.open')"
              :to="`/huvela/notice/${data.id}`"
            />
            <UButton
              v-if="data.canEdit"
              color="neutral"
              variant="outline"
              icon="i-lucide-pencil"
              :label="t('huvela.intranet.publications.reader.edit')"
              :to="`/huvela/intranet/announcements/${data.id}`"
            />
            <UButton
              v-if="!data.readOnlySpace"
              color="neutral"
              variant="outline"
              icon="i-lucide-flag"
              :label="t('huvela.intranet.moderation.report.open')"
              @click="reporting = true"
            />
          </div>
          <CommentThread
            v-if="data.commentsOpen || data.comments > 0"
            :publication-id="data.id"
          />
          <ReportSlideover
            v-model:open="reporting"
            :target="{ kind: 'publication', id: data.id }"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
