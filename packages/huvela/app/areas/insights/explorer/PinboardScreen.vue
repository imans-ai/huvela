<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { HuvelaRegion } from '../../../kernel/screens';
import { SortableList } from '../../../kernel/visual';
import { type ViewSummary, copy, usePinboard, useSavePinboard, useSavedViews } from './queries';

const props = defineProps<{ id: string }>();
const query = usePinboard(() => props.id);
const visible = useSavedViews();
const save = useSavePinboard();
const { t } = useI18n();
const title = ref('');
const tiles = ref<ViewSummary[]>([]);
const addId = ref<string>();
const changed = computed(() => title.value !== query.data?.title || tiles.value.map(({ id }) => id).join(',') !== query.data?.views.map(({ id }) => id).join(','));
watch(() => query.data, (data) => {
  title.value = data?.title ?? '';
  tiles.value = [...(data?.views ?? [])];
}, { immediate: true });
function add() {
  const view = visible.data?.views.find(({ id }) => id === addId.value);
  if (view && !tiles.value.some(({ id }) => id === view.id)) tiles.value = [...tiles.value, view];
  addId.value = undefined;
}
async function store(version: number) {
  const answer = await save.run({ id: props.id, title: title.value, viewIds: tiles.value.map(({ id }) => id) }, { expectedVersion: version });
  if (answer) await query.refresh();
}
const sorting = computed(() => ({
  title: t(`${copy}.pinboards`), keys: t(`${copy}.reorder`), earlier: (name: string) => t(`${copy}.earlier`, { name }),
  later: (name: string) => t(`${copy}.later`, { name }), locked: (name: string) => name,
  moved: (name: string, position: number, total: number) => t(`${copy}.moved`, { name, position, total }),
}));
</script>

<template>
  <HuvelaRegion :query="query">
    <template #default="{ data }">
      <div class="flex flex-col gap-5">
        <ImansSectionHeader
          :title="data.title"
          :description="t(`${copy}.reorder`)"
        />
        <SortableList
          v-model="tiles"
          :item-key="item => item.id"
          :item-label="item => item.title"
          :copy="sorting"
        >
          <template #item="{ item }">
            <UCard>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <UButton
                  variant="link"
                  :to="`/huvela/insights/views/${item.id}`"
                >
                  {{ item.title }}
                </UButton>
                <UButton
                  variant="ghost"
                  color="neutral"
                  @click="tiles = tiles.filter(tile => tile.id !== item.id)"
                >
                  {{ t(`${copy}.remove`) }}
                </UButton>
              </div>
              <p class="text-sm text-muted">
                {{ t(`${copy}.states.${item.state}`) }}
              </p>
            </UCard>
          </template>
        </SortableList>
        <div class="flex flex-wrap gap-3">
          <USelectMenu
            v-model="addId"
            value-key="value"
            :placeholder="t(`${copy}.saved_views`)"
            :aria-label="t(`${copy}.saved_views`)"
            :items="(visible.data?.views ?? []).filter(item => !tiles.some(tile => tile.id === item.id)).map(item => ({ value: item.id, label: item.title }))"
          />
          <UButton
            variant="outline"
            :disabled="!addId || tiles.length >= 30"
            @click="add"
          >
            {{ t(`${copy}.add_view`) }}
          </UButton>
        </div>
        <div class="flex flex-wrap items-end gap-3">
          <UFormField :label="t(`${copy}.title`)">
            <UInput
              v-model="title"
              maxlength="120"
            />
          </UFormField>
          <UButton
            :disabled="!changed || !title.trim()"
            :loading="save.pending"
            @click="store(data.version)"
          >
            {{ t(`${copy}.save_pinboard`) }}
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
