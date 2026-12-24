<script setup lang="ts">
import { PersonAvatar } from '../../../kernel/people-port';
/**
 * One announcement or post in the feed: a large row that opens it. A post shows its author and its
 * text (it has no title); both show how many comments and reactions everyone sees. Pinned,
 * important, archived and "shown in another language" are each a badge with a word, never a colour
 * alone. A reader asked to confirm it sees the due date and the notice of who sees whether they
 * opened and confirmed it, and the card shows the title and the excerpt only: reading is in the
 * full view. Otherwise its images show as a row of thumbnails, linked for the whole page in one
 * batch.
 */
import { computed } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import ConfirmationNotice from '../announcements/ConfirmationNotice.vue';
import AttachmentGallery from '../publications/AttachmentGallery.vue';
import { bylineName, localeName, spaceName } from '../publications/labels';
import type { PublicationCard } from '../publications/types';

const props = defineProps<{ card: PublicationCard }>();
/** A card that carried the notice opens the full view without the interstitial. */
const target = computed(() => {
  if (props.card.kind === 'event') return `/huvela/events/${props.card.id}`;
  return props.card.confirmation ? `/huvela/feed/${props.card.id}?notice=1` : `/huvela/feed/${props.card.id}`;
});
const asked = computed(() => (props.card.confirmation?.state === 'pending' ? props.card.confirmation : null));
const { t } = useI18n();
const format = useTimeFormat();
const post = computed(() => props.card.kind === 'post');
const reactions = computed(() => Object.values(props.card.reactions.counts).reduce((total, count) => total + count, 0));
const meta = computed(() => [
  props.card.issuer?.name,
  bylineName(props.card.byline, t),
  spaceName(props.card.space, t),
  format.instant(props.card.publishedAt, { dateStyle: 'medium' }),
].filter((part): part is string => Boolean(part)).join(' · '));
</script>

<template>
  <NuxtLink
    :to="target"
    class="flex min-h-16 flex-col gap-1 rounded-md px-2 py-3 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
  >
    <span class="flex flex-wrap items-center gap-2">
      <UBadge
        v-if="card.pinned"
        icon="i-lucide-pin"
        color="neutral"
        variant="subtle"
        :label="t('huvela.intranet.feed.badges.pinned')"
      />
      <UBadge
        v-if="card.priority === 'important'"
        icon="i-lucide-megaphone"
        color="warning"
        variant="subtle"
        :label="t('huvela.intranet.feed.badges.important')"
      />
      <UBadge
        v-if="card.archived"
        icon="i-lucide-archive"
        color="neutral"
        variant="outline"
        :label="t('huvela.intranet.feed.badges.archived')"
      />
      <UBadge
        v-if="asked"
        icon="i-lucide-check-check"
        color="info"
        variant="subtle"
        :label="t('huvela.intranet.announcements.card.confirm_by', { date: format.date(asked.dueOn) })"
      />
      <UBadge
        v-if="card.flagged"
        icon="i-lucide-hourglass"
        color="neutral"
        variant="outline"
        :label="t('huvela.intranet.interactions.post.flagged_badge')"
      />
      <span
        v-if="!post"
        class="font-medium text-highlighted"
      >{{ card.title }}</span>
    </span>
    <span
      v-if="post && card.excerpt === ''"
      class="text-sm text-muted italic"
    >{{ t('huvela.intranet.interactions.thread.erased') }}</span>
    <span
      v-else
      class="text-sm"
    >{{ card.excerpt }}</span>
    <AttachmentGallery
      v-if="!card.confirmation && card.attachments.length > 0"
      :attachments="card.attachments"
      compact
    />
    <span class="flex items-center gap-2 text-sm text-muted">
      <PersonAvatar
        v-if="card.byline?.standing === 'current' && card.byline.name"
        :person-id="card.byline.personId"
        :name="card.byline.name"
        size="xs"
        aria-hidden="true"
      />
      {{ meta }}
    </span>
    <span
      v-if="card.comments > 0 || reactions > 0"
      class="flex flex-wrap gap-3 text-sm text-muted"
    >
      <span v-if="card.comments > 0">{{ t('huvela.intranet.interactions.card.comments', { count: card.comments }, card.comments) }}</span>
      <span v-if="reactions > 0">{{ t('huvela.intranet.interactions.card.reactions', { count: reactions }, reactions) }}</span>
    </span>
    <span
      v-if="card.fallback"
      class="text-sm text-muted"
    >{{ t('huvela.intranet.publications.reader.fallback', { language: localeName(card.locale, t) }) }}</span>
    <ConfirmationNotice
      v-if="card.confirmation"
      :shared="card.confirmation.shared"
      :policy-linked="card.confirmation.policyLinked"
      compact
    />
  </NuxtLink>
</template>
