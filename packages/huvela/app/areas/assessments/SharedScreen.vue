<script setup lang="ts">
/**
 * Shared with me (`/huvela/me/assessments/shared`): the results colleagues shared with the viewer
 * that are open today, and one of them when chosen (`?share=`). A share that ended is gone.
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../../kernel/screens';
import { useTimeFormat } from '../../kernel/time';
import SharedResult from './SharedResult.vue';
import { localized } from './model';
import { useSharedWithMe } from './queries';

const { t, locale } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const shared = useSharedWithMe();
const shareId = computed(() => (typeof route.query.share === 'string' ? route.query.share : ''));
</script>

<template>
  <div class="flex flex-col gap-6">
    <template v-if="shareId">
      <div>
        <UButton
          :label="t('huvela.assessments.shared.back')"
          icon="i-lucide-arrow-left"
          color="neutral"
          variant="ghost"
          to="/huvela/me/assessments/shared"
        />
      </div>
      <SharedResult :share-id="shareId" />
    </template>
    <HuvelaRegion
      v-else
      :query="shared"
      :empty="{ icon: 'i-lucide-users', title: t('huvela.assessments.shared.empty_title'), description: t('huvela.assessments.shared.empty_description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-2">
          <li
            v-for="item in data"
            :key="item.shareId"
          >
            <NuxtLink
              :to="{ path: '/huvela/me/assessments/shared', query: { share: item.shareId } }"
              class="flex min-h-16 flex-col gap-1 rounded-md border border-default p-4 hover:bg-elevated"
            >
              <span class="font-medium">{{ t('huvela.assessments.shared.row', { name: item.sharerName, instrument: localized(item.name, locale) }) }}</span>
              <span class="text-sm text-muted">{{ t('huvela.assessments.shared.until', { date: format.date(item.expiresOn) }) }}</span>
            </NuxtLink>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </div>
</template>
