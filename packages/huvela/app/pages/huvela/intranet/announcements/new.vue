<script setup lang="ts">
/**
 * A new announcement (`/huvela/intranet/announcements/new`): the editor, opened from the feed or
 * from a Space (`?space=`). A communicator speaks for the Issuers a Grant covers; a Space owner for
 * the bound unit. Saving keeps a draft and opens its page, where the warnings, review and
 * publishing are.
 */
import { computed } from 'vue';
import { AnnouncementEditor } from '../../../../areas/intranet';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.intranet', to: '/huvela/feed' }, { labelKey: 'huvela.intranet.breadcrumbs.new_announcement' }],
  permission: 'huvela.intranet.post',
});

const { t } = useI18n();
const route = useRoute();
const spaceId = computed(() => (typeof route.query.space === 'string' && route.query.space ? route.query.space : null));
</script>

<template>
  <ImansPage
    id="huvela-intranet-announcements-new"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-megaphone"
        :title="t('huvela.intranet.breadcrumbs.new_announcement')"
        :description="t('huvela.intranet.publications.editor.description')"
      />
    </template>
    <AnnouncementEditor
      :space-id="spaceId"
      @saved="id => navigateTo(`/huvela/intranet/announcements/${id}`)"
    />
  </ImansPage>
</template>
