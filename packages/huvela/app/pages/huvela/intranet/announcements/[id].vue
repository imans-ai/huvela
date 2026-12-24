<script setup lang="ts">
/**
 * One announcement's editor (`/huvela/intranet/announcements/[id]`): the content on the left, and
 * what happens next beside it (whom it addresses and its warnings, review, publishing now or at a
 * time, pins, withdrawing), below the content on a phone. Whoever may not author it gets no access.
 */
import { computed } from 'vue';
import { AnnouncementActions, AnnouncementEditor, useAnnouncementDraft } from '../../../../areas/intranet';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.intranet', to: '/huvela/feed' }, { labelKey: 'huvela.intranet.breadcrumbs.announcement' }],
  permission: 'huvela.intranet.post',
});

const { t } = useI18n();
const route = useRoute();
const id = computed(() => String(route.params.id));
const draft = useAnnouncementDraft(id);
async function refresh() {
  await draft.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-intranet-announcements-id"
    width="full"
  >
    <HuvelaRegion :query="draft">
      <template #default="{ data }">
        <div class="flex flex-col gap-8 @3xl:flex-row">
          <div class="flex min-w-0 flex-1 flex-col gap-4">
            <UButton
              v-if="data.publishedNumber !== null"
              class="self-start"
              color="neutral"
              variant="outline"
              icon="i-lucide-eye"
              :label="t('huvela.intranet.publications.editor.open_reader')"
              :to="`/huvela/feed/${data.id}`"
            />
            <AnnouncementEditor
              :draft="data"
              @saved="refresh()"
            />
          </div>
          <aside class="flex flex-col gap-4 @3xl:w-96">
            <AnnouncementActions
              :draft="data"
              @changed="refresh()"
            />
          </aside>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
