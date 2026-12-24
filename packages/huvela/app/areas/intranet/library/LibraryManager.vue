<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import LibraryForm from './LibraryForm.vue';
import { type Folder, type LibraryPage, type LibraryRow, endpoint, key } from './model';

const { t, locale } = useI18n();
const route = useRoute();
const folder = computed(() => typeof route.query.folder === 'string' ? route.query.folder : undefined);
const page = useHuvelaQuery<LibraryPage>(computed(() => `${endpoint}/manage?${new URLSearchParams({ locale: locale.value, ...(folder.value ? { folderId: folder.value } : {}) })}`));
const tree = useHuvelaQuery<LibraryPage>(`${endpoint}/manage?allFolders=true`);
const folderForm = ref(false);
const itemForm = ref(false);
const moveForm = ref(false);
const editing = ref<Folder>();
const moving = ref<LibraryRow>();
const archiving = ref<LibraryRow>();
const archive = useHuvelaCommand<{ id: string }, unknown>('POST', `${endpoint}/archive`);

async function reload() {
  await Promise.all([page.refresh(), tree.refresh()]);
}

async function confirmArchive() {
  const row = archiving.value;
  if (!row || !await archive.run({ id: row.id }, { expectedVersion: row.version })) return;
  archiving.value = undefined;
  await page.refresh();
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="flex flex-wrap gap-3">
      <UButton
        :label="t(`${key}.new_folder`)"
        icon="i-lucide-folder-plus"
        variant="outline"
        @click="editing = undefined; folderForm = true"
      />
      <UButton
        :label="t(`${key}.new_item`)"
        icon="i-lucide-plus"
        @click="itemForm = true"
      />
    </div>
    <LibraryForm
      v-model:open="folderForm"
      mode="folder"
      :folders="tree.data?.folders"
      :folder="editing"
      @saved="reload"
    />
    <LibraryForm
      v-model:open="itemForm"
      mode="item"
      :folders="tree.data?.folders"
      @saved="reload"
    />
    <LibraryForm
      v-model:open="moveForm"
      mode="move"
      :folders="tree.data?.folders"
      :row="moving"
      @saved="reload"
    />
    <HuvelaRegion :query="page">
      <template #default="{ data }">
        <nav
          v-if="data.path.length"
          :aria-label="t(`${key}.folders`)"
          class="flex flex-wrap gap-3"
        >
          <NuxtLink
            to="/huvela/intranet/library"
            class="text-primary"
          >{{ t(`${key}.folders`) }}</NuxtLink>
          <NuxtLink
            v-for="entry in data.path"
            :key="entry.id"
            :to="{ path: '/huvela/intranet/library', query: { folder: entry.id } }"
            class="text-primary"
          >{{ entry.name }}</NuxtLink>
        </nav>
        <ul
          class="divide-y divide-default"
          role="list"
        >
          <li
            v-for="entry in data.folders"
            :key="entry.id"
            class="flex min-h-16 flex-wrap items-center gap-3 px-3 py-2"
          >
            <NuxtLink
              :to="{ path: '/huvela/intranet/library', query: { folder: entry.id } }"
              class="text-primary"
            >{{ entry.name }}</NuxtLink>
            <UButton
              :label="t(`${key}.save_folder`)"
              variant="ghost"
              @click="editing = entry; folderForm = true"
            />
          </li>
        </ul>
        <ImansSectionHeader :title="t(`${key}.items`)" />
        <ul
          class="divide-y divide-default"
          role="list"
        >
          <li
            v-for="item in data.items"
            :key="item.id"
            class="flex min-h-16 flex-col gap-2 px-3 py-2"
          >
            <div class="flex flex-wrap items-center gap-3">
              <NuxtLink
                :to="`/huvela/library/${item.id}`"
                class="text-primary"
              >{{ item.title }}</NuxtLink>
              <UBadge
                color="neutral"
                variant="subtle"
              >
                {{ t(`${key}.states.${item.state}`) }}
              </UBadge>
              <span
                v-if="item.reviewBy"
                class="text-muted"
              >{{ t(`${key}.review_by`) }}: {{ item.reviewBy }}</span>
            </div>
            <div
              v-if="item.state !== 'archived'"
              class="flex flex-wrap gap-2"
            >
              <UButton
                :label="t(`${key}.move`)"
                variant="ghost"
                @click="moving = item; moveForm = true"
              />
              <UButton
                :label="t(`${key}.archive`)"
                variant="ghost"
                color="error"
                @click="archiving = item"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <UModal
      :open="Boolean(archiving)"
      :title="t(`${key}.archive`)"
      :description="t(`${key}.archive_description`)"
      @update:open="(value) => { if (!value) archiving = undefined; }"
    >
      <template #body>
        <ImansFormError
          v-if="archive.message"
          :message="archive.message"
        />
        <UButton
          :label="t(`${key}.archive`)"
          color="error"
          :loading="archive.pending"
          @click="confirmArchive"
        />
      </template>
    </UModal>
  </div>
</template>
