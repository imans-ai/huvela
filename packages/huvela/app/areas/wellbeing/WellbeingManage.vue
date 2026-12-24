<script setup lang="ts">
import { HuvelaRegion } from '../../kernel/screens';
import { type ManagedProgramme, useWellbeingList } from './queries';
import ProgrammeDetails from './ProgrammeDetails.vue';
import ProgrammeForm from './ProgrammeForm.vue';

const { t } = useI18n();
const rows = useWellbeingList<ManagedProgramme>('manage');
const search = ref('');
const open = ref(false);
const editing = ref<ManagedProgramme | null>(null);
const selectedId = ref('');
const selected = computed(() => rows.data?.find(row => row.id === selectedId.value));

function edit(programme: ManagedProgramme | null) {
  editing.value = programme;
  open.value = true;
}

async function saved() {
  open.value = false;
  await rows.refresh();
}
</script>

<template>
  <ImansToolbar v-model:search="search">
    <UButton
      icon="i-lucide-plus"
      @click="edit(null)"
    >
      {{ t('huvela.wellbeing.create') }}
    </UButton>
  </ImansToolbar>
  <HuvelaRegion
    :query="rows"
    :empty="{ icon: 'i-lucide-heart-pulse', title: t('huvela.wellbeing.empty') }"
  >
    <template #default="{ data }">
      <ul class="space-y-2">
        <li
          v-for="item in data.filter((row) => row.title.toLocaleLowerCase().includes(search.toLocaleLowerCase().trim()))"
          :key="item.id"
          class="flex flex-wrap items-center gap-2"
        >
          <UButton
            variant="ghost"
            @click="selectedId = selectedId === item.id ? '' : item.id"
          >
            {{ item.title }}
          </UButton>
          <span class="text-muted">{{ t(`huvela.wellbeing.kinds.${item.kind}`) }}</span>
          <UButton
            variant="outline"
            @click="edit(item)"
          >
            {{ t('huvela.wellbeing.edit') }}
          </UButton>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
  <UCard
    v-if="selected"
    class="mt-4"
  >
    <ImansSectionHeader :title="selected.title" />
    <ProgrammeDetails
      :key="selected.id"
      :programme="selected"
      @changed="rows.refresh()"
    />
  </UCard>
  <ProgrammeForm
    v-if="open"
    v-model:open="open"
    :programme="editing"
    @saved="saved"
  />
</template>
