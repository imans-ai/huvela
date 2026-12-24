<script setup lang="ts">
/**
 * The Feedback about one report the viewer reads as their manager today: only what was sent
 * "recipient and manager" on the relationship they manage. A former manager reads nothing; the
 * server decides, the list shows what it sent.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import FeedbackCard from './FeedbackCard.vue';
import { useFeedbackFor } from './queries';

const props = defineProps<{ personId: string; name: string }>();

const { t } = useI18n();
const feedback = useFeedbackFor(() => props.personId);
</script>

<template>
  <HuvelaRegion
    :query="feedback"
    :empty="{ icon: 'i-lucide-messages-square', title: t('huvela.performance.feedback.team.none_title'), description: t('huvela.performance.feedback.team.none_description', { name }) }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-3">
        <FeedbackCard
          v-for="item in data.received"
          :key="item.id"
          :item="item"
          @changed="feedback.refresh"
        />
      </div>
    </template>
  </HuvelaRegion>
</template>
