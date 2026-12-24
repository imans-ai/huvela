<script setup lang="ts">
import { computed, ref } from 'vue';
import { HuvelaRegion, useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import LibraryForm from './LibraryForm.vue';
import { type LibraryDetail, endpoint, key } from './model';

const props = defineProps<{ id: string }>();
const { t, locale } = useI18n();
const page = useHuvelaQuery<LibraryDetail>(computed(() => `${endpoint}/${props.id}`));
const open = ref(false);
const publishing = ref(false);
const note = ref('');
const publish = useHuvelaCommand<{ id: string; changeNote: string }, LibraryDetail>('POST', `${endpoint}/publish`);

async function publishDraft(version: number) {
  if (!await publish.run({ id: props.id, changeNote: note.value }, { expectedVersion: version })) return;
  publishing.value = false;
  note.value = '';
  await page.refresh();
}
</script>

<template>
  <HuvelaRegion :query="page">
    <template #default="{ data }">
      <div class="flex flex-col gap-4">
        <ImansSectionHeader :title="(data.current ?? data.draft)?.variants.find((variant) => variant.locale === locale)?.title ?? (data.current ?? data.draft)?.variants[0]?.title ?? t(`${key}.items`)" />
        <p
          v-if="data.current"
          class="whitespace-pre-wrap"
        >
          {{ (data.current.variants.find((variant) => variant.locale === locale) ?? data.current.variants[0])?.summary }}
        </p>
        <img
          v-if="data.display && data.current?.altText"
          :src="data.display.url"
          :alt="data.current.altText"
          class="max-h-96 w-fit max-w-full object-contain"
        >
        <UButton
          v-if="data.current?.url"
          :to="data.current.url"
          target="_blank"
          rel="noopener noreferrer"
          :label="t(`${key}.open_link`)"
          class="w-fit"
        />
        <UButton
          v-if="data.current?.documentVersionId && data.downloads[data.current.documentVersionId]"
          :href="data.downloads[data.current.documentVersionId]?.url"
          :label="t(`${key}.download`)"
          icon="i-lucide-download"
          class="w-fit"
        />
        <template v-if="data.policy">
          <p v-if="data.policy.acceptance">
            {{ t(`${key}.acceptance.${data.policy.acceptance}`) }}
          </p>
          <UButton
            v-if="data.downloads[data.policy.versionId]"
            :href="data.downloads[data.policy.versionId]?.url"
            :label="t(`${key}.download`)"
            icon="i-lucide-download"
            class="w-fit"
          />
        </template>
        <p v-if="data.current">
          {{ t(`${key}.version`, { number: data.current.number }) }}<span v-if="data.current.changeNote"> — {{ data.current.changeNote }}</span>
        </p>
        <div
          v-if="data.editable && data.state !== 'archived'"
          class="flex flex-wrap gap-3"
        >
          <UButton
            :label="t(`${key}.edit_draft`)"
            variant="outline"
            @click="open = true"
          />
          <UButton
            v-if="data.draft"
            :label="t(`${key}.publish`)"
            @click="publishing = true"
          />
        </div>
        <LibraryForm
          v-if="data.editable"
          v-model:open="open"
          mode="item"
          :detail="data"
          @saved="page.refresh()"
        />
        <ImansFormSlideover
          v-model:open="publishing"
          :title="t(`${key}.publish`)"
          form-id="library-publish"
          :submit-label="t(`${key}.publish`)"
          :loading="publish.pending"
        >
          <UForm
            id="library-publish"
            :state="{ note }"
            class="flex flex-col gap-4"
            @submit="publishDraft(data.version)"
          >
            <UFormField
              name="note"
              :label="t(`${key}.change_note`)"
              :required="Boolean(data.current)"
            >
              <UTextarea
                v-model="note"
                :maxlength="2000"
                class="w-full"
              />
            </UFormField>
            <ImansFormError
              v-if="publish.message"
              :message="publish.message"
            />
          </UForm>
        </ImansFormSlideover>
        <section
          v-if="data.history.length"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader :title="t(`${key}.history`)" />
          <ul
            class="divide-y divide-default"
            role="list"
          >
            <li
              v-for="revision in data.history"
              :key="revision.id"
              class="flex min-h-16 flex-wrap items-center gap-3 px-3 py-2"
            >
              <span>{{ t(`${key}.version`, { number: revision.number }) }}<span v-if="revision.changeNote"> — {{ revision.changeNote }}</span></span>
              <UButton
                v-if="revision.documentVersionId && data.downloads[revision.documentVersionId]"
                :href="data.downloads[revision.documentVersionId]?.url"
                variant="ghost"
                :label="t(`${key}.download`)"
              />
            </li>
          </ul>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
