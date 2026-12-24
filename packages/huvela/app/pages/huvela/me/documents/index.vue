<script setup lang="ts">
/**
 * For me › My documents: the requests waiting for the viewer (upload one, or see that it awaits
 * review) and their own Documents, each opening the viewer. A person may also send a document of
 * their own, from the header and from the empty state; it waits for review. Phone-first: large
 * rows, no table. A viewer not linked to a Person sees why nothing is here.
 */
import { ref } from 'vue';
import {
  DocumentUploadForm, type RequestView, documentName, expiryColor, requestColor, typeLabel, useMyDocuments,
} from '../../../../kernel/documents';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.documents.nav.mine' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const format = useImansFormat();
const mine = useMyDocuments();
const label = (key: string) => t(key);
const toast = useToast();
const uploading = ref<RequestView | null>(null);
const uploadOpen = ref(false);
const ownOpen = ref(false);

function upload(request: RequestView) {
  uploading.value = request;
  uploadOpen.value = true;
}

async function sent() {
  toast.add({ title: t('huvela.documents.mine.sent'), color: 'success', icon: 'i-lucide-check' });
  await mine.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-documents"
    width="medium"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #actions>
          <UButton
            v-if="mine.data?.linked"
            :label="t('huvela.documents.mine.upload_own')"
            icon="i-lucide-upload"
            color="primary"
            @click="ownOpen = true"
          />
        </template>
      </ImansToolbar>
    </template>
    <HuvelaRegion
      :query="mine"
      :empty="{
        icon: 'i-lucide-folder-open',
        title: t('huvela.documents.mine.empty.title'),
        description: t('huvela.documents.mine.empty.description'),
        actionLabel: t('huvela.documents.mine.upload_own'),
      }"
      @empty-action="ownOpen = true"
    >
      <template #default="{ data }">
        <HuvelaNothingForYou
          v-if="!data.linked"
          icon="i-lucide-folder-open"
          :title="t('huvela.documents.mine.unlinked.title')"
          :description="t('huvela.documents.mine.unlinked.description')"
        />
        <div
          v-else
          class="flex flex-col gap-6"
        >
          <section
            v-if="data.requests.length > 0"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader :title="t('huvela.documents.mine.requests')" />
            <ul
              role="list"
              class="grid grid-cols-1 gap-3"
            >
              <li
                v-for="request in data.requests"
                :key="request.id"
                class="flex min-h-16 flex-col gap-3 rounded-md border border-default bg-default p-4 @3xl:flex-row @3xl:items-center"
              >
                <span class="min-w-0 flex-1">
                  <span class="block font-heading text-base font-medium text-highlighted">
                    {{ typeLabel(request.type, label) }}
                  </span>
                  <span class="mt-1 block text-sm text-muted">
                    {{ t('huvela.documents.mine.due', { date: format.date(request.dueOn) }) }}
                  </span>
                </span>
                <UBadge
                  :label="t(request.overdue ? 'huvela.documents.request_states.overdue' : `huvela.documents.request_states.${request.state}`)"
                  :color="requestColor(request)"
                  variant="subtle"
                  class="self-start @3xl:self-center"
                />
                <UButton
                  v-if="request.state === 'open'"
                  :label="t('huvela.documents.mine.upload')"
                  icon="i-lucide-upload"
                  color="primary"
                  class="justify-center"
                  @click="upload(request)"
                />
              </li>
            </ul>
          </section>
          <section class="flex flex-col gap-3">
            <ImansSectionHeader :title="t('huvela.documents.mine.documents')" />
            <p
              v-if="data.documents.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.documents.mine.no_documents') }}
            </p>
            <ul
              v-else
              role="list"
              class="grid grid-cols-1 gap-3"
            >
              <li
                v-for="item in data.documents"
                :key="item.id"
              >
                <NuxtLink
                  :to="`/huvela/me/documents/${item.id}`"
                  class="group flex min-h-16 items-center gap-4 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors"
                >
                  <UIcon
                    name="i-lucide-file-text"
                    class="size-6 shrink-0 text-dimmed"
                    aria-hidden="true"
                  />
                  <span class="min-w-0 flex-1">
                    <span class="block font-heading text-base font-medium text-highlighted">
                      {{ documentName(item, label) }}
                    </span>
                    <span class="mt-1 block text-sm text-muted">
                      {{ typeLabel(item.type, label) }}<template v-if="item.draft">
                        · {{ t('huvela.documents.mine.in_review') }}
                      </template>
                    </span>
                  </span>
                  <UBadge
                    v-if="item.expiresOn"
                    :label="t(`huvela.documents.expiry.${item.expiry}`, { date: format.date(item.expiresOn) })"
                    :color="expiryColor(item.expiry)"
                    variant="subtle"
                  />
                  <UIcon
                    name="i-lucide-chevron-right"
                    class="size-5 shrink-0 text-dimmed"
                    aria-hidden="true"
                  />
                </NuxtLink>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </HuvelaRegion>
    <DocumentUploadForm
      v-model:open="ownOpen"
      @saved="sent"
    />
    <DocumentUploadForm
      v-if="uploading"
      v-model:open="uploadOpen"
      :request-id="uploading.id"
      :expected-version="uploading.version"
      @saved="mine.refresh()"
    />
  </ImansPage>
</template>
