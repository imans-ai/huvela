<script setup lang="ts">
import { HuvelaRegion } from '../../../kernel/screens';
import { usePoolProfile } from './queries';

const props = defineProps<{ personId: string }>();
const { t } = useI18n();
const profile = usePoolProfile(() => props.personId);
</script>

<template>
  <HuvelaRegion :query="profile">
    <template #default="{ data }">
      <div class="flex flex-col gap-3">
        <ImansSectionHeader :title="data.headline ?? t('huvela.recruiting.talent.section.title')" />
        <p v-if="data.summary">
          {{ data.summary }}
        </p>
        <ul
          v-if="data.experience.length"
          class="flex flex-col gap-2"
        >
          <li
            v-for="(item, index) in data.experience"
            :key="index"
          >
            {{ item.title }}<span v-if="item.organization"> · {{ item.organization }}</span>
          </li>
        </ul>
        <p v-else-if="!data.summary">
          {{ t('huvela.recruiting.talent.section.empty') }}
        </p>
      </div>
    </template>
  </HuvelaRegion>
</template>
