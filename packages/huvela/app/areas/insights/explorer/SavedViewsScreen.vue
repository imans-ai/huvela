<script setup lang="ts">
import { ref } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { copy, useSavePinboard, useSavedViews } from './queries';

const list = useSavedViews();
const save = useSavePinboard();
const { t } = useI18n();
const title = ref('');
const viewIds = ref<string[]>([]);
async function create() {
  const board = await save.run({ title: title.value, viewIds: viewIds.value }, { idempotencyKey: crypto.randomUUID() });
  if (board) await navigateTo(`/huvela/insights/pinboards/${board.id}`);
}
</script>

<template>
  <HuvelaRegion :query="list">
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <ImansSectionHeader
          :title="t(`${copy}.saved_views`)"
          :description="t(`${copy}.saved_intro`)"
        />
        <ul
          v-if="data.views.length"
          class="grid gap-3 @3xl:grid-cols-2"
        >
          <li
            v-for="item in data.views"
            :key="item.id"
          >
            <UCard>
              <UButton
                variant="link"
                :to="`/huvela/insights/views/${item.id}`"
              >
                {{ item.title }}
              </UButton>
              <p class="text-sm text-muted">
                {{ t(`${copy}.${item.owned ? 'mine' : 'shared'}`) }} · {{ t(`${copy}.states.${item.state}`) }}
              </p>
            </UCard>
          </li>
        </ul>
        <ImansEmptyState
          v-else
          icon="i-lucide-bookmark"
          :title="t(`${copy}.no_views`)"
          :heading-level="2"
        />
        <UButton
          class="self-start"
          variant="outline"
          to="/huvela/insights/explore"
        >
          {{ t(`${copy}.heading`) }}
        </UButton>
        <ImansSectionHeader :title="t(`${copy}.pinboards`)" />
        <ul
          v-if="data.pinboards.length"
          class="grid gap-3 @3xl:grid-cols-2"
        >
          <li
            v-for="board in data.pinboards"
            :key="board.id"
          >
            <UCard>
              <UButton
                variant="link"
                :to="`/huvela/insights/pinboards/${board.id}`"
              >
                {{ board.title }}
              </UButton>
            </UCard>
          </li>
        </ul>
        <div class="flex flex-wrap items-end gap-3">
          <UFormField :label="t(`${copy}.title`)">
            <UInput
              v-model="title"
              maxlength="120"
            />
          </UFormField>
          <UFormField :label="t(`${copy}.saved_views`)">
            <USelectMenu
              v-model="viewIds"
              multiple
              value-key="value"
              :items="data.views.map(item => ({ value: item.id, label: item.title }))"
            />
          </UFormField>
          <UButton
            :disabled="!title.trim() || viewIds.length > 30"
            :loading="save.pending"
            @click="create"
          >
            {{ t(`${copy}.create_pinboard`) }}
          </UButton>
        </div>
        <ImansFormError
          v-if="save.message"
          :message="save.message"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
