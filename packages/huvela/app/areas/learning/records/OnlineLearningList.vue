<script setup lang="ts">
import { HuvelaRegion, useHuvelaQuery } from '../../../kernel/screens';
import type { PlayerSummary } from './player-model';

const { t } = useI18n();
const query = useHuvelaQuery<PlayerSummary[]>('/api/huvela/ui/learning/my-learning?player=true', { isEmpty: rows => rows.length === 0 });
</script>

<template>
  <section
    aria-labelledby="online-learning-title"
    class="space-y-3"
  >
    <h2 id="online-learning-title">
      {{ t('huvela.learning_player.online') }}
    </h2>
    <HuvelaRegion
      :query="query"
      :empty="{ icon: 'i-lucide-graduation-cap', title: t('huvela.learning_player.empty') }"
    >
      <template #default="{ data }">
        <ul class="space-y-3">
          <li
            v-for="course in data"
            :key="course.id"
          >
            <UButton
              :to="`/huvela/me/learning/${course.id}`"
              color="neutral"
              variant="outline"
              block
              class="min-h-16 justify-between text-start"
            >
              <span>{{ course.title }}</span>
              <UBadge
                color="neutral"
                variant="subtle"
              >
                {{ t(`huvela.learning_player.states.${course.state}`) }}
              </UBadge>
            </UButton>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </section>
</template>
