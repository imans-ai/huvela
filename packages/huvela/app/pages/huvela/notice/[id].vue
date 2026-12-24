<script setup lang="ts">
/**
 * The printable notice of a common-area announcement (`/huvela/notice/[id]`): title, Issuer, date,
 * version and text, with the short link `/huvela/p/[id]` (it asks for sign-in and carries no token)
 * for the people who read it on paper. Reading or printing it is not an open.
 */
import { computed } from 'vue';
import { imansSanitizeRichText } from '@imans/shell/app/utils/richText';
import { usePrintableNotice } from '../../../areas/intranet';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.intranet', to: '/huvela/feed' }, { labelKey: 'huvela.intranet.announcements.notice_page.title' }],
  permission: 'huvela.intranet.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const id = computed(() => String(route.params.id));
const notice = usePrintableNotice(id);
const origin = useRequestURL().origin;
const shortLink = (path: string) => `${origin}${path}`;

function print() {
  window.print();
}
</script>

<template>
  <ImansPage
    id="huvela-notice-id"
    width="medium"
  >
    <HuvelaRegion
      :query="notice"
      :not-found="{ icon: 'i-lucide-printer', title: t('huvela.intranet.announcements.notice_page.not_found_title'), description: t('huvela.intranet.announcements.notice_page.not_found_description') }"
    >
      <template #default="{ data }">
        <article class="flex flex-col gap-4">
          <header class="flex flex-col gap-1">
            <h2 class="font-heading text-xl font-semibold text-highlighted">
              {{ data.title }}
            </h2>
            <p class="text-sm text-muted">
              {{ t('huvela.intranet.announcements.notice_page.meta', { issuer: data.issuer ?? '—', date: format.date(data.publishedOn, { dateStyle: 'long' }), number: data.versionNumber }) }}
            </p>
          </header>
          <!-- eslint-disable-next-line vue/no-v-html -- sanitized with the App Shell's allow-list, on the server and here -->
          <div
            class="flex flex-col gap-3"
            v-html="imansSanitizeRichText(data.bodyHtml)"
          />
          <p class="text-sm">
            {{ t('huvela.intranet.announcements.notice_page.link', { link: shortLink(data.shortPath) }) }}
          </p>
          <UButton
            class="self-start print:hidden"
            color="neutral"
            variant="outline"
            icon="i-lucide-printer"
            :label="t('huvela.intranet.announcements.notice_page.print')"
            @click="print"
          />
        </article>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
