<script setup lang="ts">
import { PersonAvatar } from '../../../kernel/people-port';
/**
 * One announcement as a reader sees it: title, Issuer and byline, the date, the body (sanitized on
 * the server and again here, with the App Shell's allow-list), the language it is shown in when it
 * is not the reader's, the versions when there is more than one, and its images and files below the
 * text.
 */
import { computed } from 'vue';
import { imansSanitizeRichText } from '@imans/shell/app/utils/richText';
import { useTimeFormat } from '../../../kernel/time';
import AttachmentGallery from './AttachmentGallery.vue';
import { bylineName, localeName, spaceName } from './labels';
import type { PublicationView } from './types';

const props = defineProps<{ publication: PublicationView }>();
const emit = defineEmits<{ changed: [] }>();
const { t } = useI18n();
const format = useTimeFormat();
const body = computed(() => imansSanitizeRichText(props.publication.bodyHtml));
const byline = computed(() => bylineName(props.publication.byline, t));
</script>

<template>
  <article class="flex flex-col gap-4">
    <header class="flex flex-col gap-2">
      <span class="flex flex-wrap items-center gap-2">
        <UBadge
          v-if="publication.priority === 'important'"
          icon="i-lucide-megaphone"
          color="warning"
          variant="subtle"
          :label="t('huvela.intranet.feed.badges.important')"
        />
        <UBadge
          v-if="publication.pinned"
          icon="i-lucide-pin"
          color="neutral"
          variant="subtle"
          :label="t('huvela.intranet.feed.badges.pinned')"
        />
        <UBadge
          v-if="publication.archived"
          icon="i-lucide-archive"
          color="neutral"
          variant="outline"
          :label="t('huvela.intranet.feed.badges.archived')"
        />
        <UBadge
          color="neutral"
          variant="outline"
          :label="t(`huvela.intranet.publications.categories.${publication.category}`)"
        />
      </span>
      <h2 class="font-heading text-xl font-semibold text-highlighted">
        {{ publication.title }}
      </h2>
      <p class="text-sm text-muted">
        <PersonAvatar
          v-if="publication.byline?.standing === 'current' && publication.byline.name"
          :person-id="publication.byline.personId"
          :name="publication.byline.name"
          size="xs"
          class="me-2 align-middle"
          aria-hidden="true"
        />
        <template v-if="publication.boardEmployer">
          {{ t('huvela.intranet.boards.employer') }} ·
        </template>{{ t('huvela.intranet.publications.reader.byline', { issuer: publication.issuer?.name ?? spaceName(publication.space, t) }) }}<template v-if="byline">
          · {{ byline }}
        </template>
        · {{ format.instant(publication.publishedAt, { dateStyle: 'long' }) }}
      </p>
      <UAlert
        v-if="publication.fallback"
        icon="i-lucide-languages"
        color="neutral"
        variant="subtle"
        :title="t('huvela.intranet.publications.reader.fallback', { language: localeName(publication.locale, t) })"
      />
    </header>
    <!-- eslint-disable-next-line vue/no-v-html -- sanitized with the App Shell's allow-list, on the server and here -->
    <div
      class="flex flex-col gap-3"
      v-html="body"
    />
    <AttachmentGallery
      :attachments="publication.attachments"
      :reportable="publication.canReportAttachments"
      :decisions="publication.attachmentDecisions"
      @changed="emit('changed')"
    />
    <div
      v-if="publication.askHr"
      class="flex flex-col items-start gap-2"
    >
      <p class="text-sm text-muted">
        {{ t('huvela.intranet.publications.reader.questions') }}
      </p>
      <UButton
        :to="publication.askHr.href"
        :label="typeof publication.askHr.title === 'string' ? publication.askHr.title : t(publication.askHr.title.key, { ...publication.askHr.title.params })"
        icon="i-lucide-message-circle-question-mark"
        color="neutral"
        variant="outline"
      />
    </div>
    <footer
      v-if="publication.versions.length > 1 || publication.expiresAt"
      class="flex flex-col gap-2 text-sm text-muted"
    >
      <p v-if="publication.expiresAt">
        {{ t(publication.archived ? 'huvela.intranet.publications.reader.expired_on' : 'huvela.intranet.publications.reader.expires_on', { date: format.instant(publication.expiresAt, { dateStyle: 'medium' }) }) }}
      </p>
      <section
        v-if="publication.versions.length > 1"
        class="flex flex-col gap-1"
      >
        <ImansSectionHeader :title="t('huvela.intranet.publications.reader.versions')" />
        <ul class="flex flex-col gap-1">
          <li
            v-for="version in publication.versions"
            :key="version.number"
          >
            {{ t('huvela.intranet.publications.reader.version_line', { number: version.number, date: format.instant(version.createdAt, { dateStyle: 'medium' }) }) }}
            <template v-if="version.changeNote">
              — {{ version.changeNote }}
            </template>
          </li>
        </ul>
      </section>
    </footer>
  </article>
</template>
