<script setup lang="ts">
/**
 * The Selection history tab of the Person Record: the Person's Candidacies the viewer reaches as a
 * recruiter, newest first, with the Opening, the dates, the furthest stage kind, the outcome and
 * the reason code. Evaluations and notes are read only by opening the Candidacy. A restricted
 * selection record is absent. The server lists the tab only for such a viewer. Props as every
 * Record tab.
 */
import { computed } from 'vue';
import type { PersonRecord } from '../../people';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { usePersonHistory } from './queries';

const props = defineProps<{ record: PersonRecord }>();
defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const personId = computed(() => props.record.person.id);
const history = usePersonHistory(personId);
</script>

<template>
  <HuvelaRegion
    :query="history"
    :empty="{ icon: 'i-lucide-user-search', title: t('huvela.recruiting.candidacies.history.empty_title'), description: t('huvela.recruiting.candidacies.history.empty_description') }"
  >
    <template #default="{ data }">
      <ul class="flex flex-col divide-y divide-default">
        <li
          v-for="item in data"
          :key="item.candidacyId"
        >
          <NuxtLink
            :to="`/huvela/recruiting/candidacies/${item.candidacyId}`"
            class="flex min-h-16 flex-col gap-1 py-2"
          >
            <span class="font-medium text-primary">{{ item.opening.number }} · {{ item.opening.title }}</span>
            <span class="text-sm text-muted">
              {{ format.instant(item.arrivedAt) }}
              <template v-if="item.closedAt"> – {{ format.instant(item.closedAt) }}</template>
            </span>
            <span class="flex flex-wrap gap-1">
              <UBadge
                v-if="item.furthestKind"
                color="neutral"
                variant="subtle"
                :label="t('huvela.recruiting.candidacies.history.furthest', { stage: t(`huvela.recruiting.configuration.stage_kinds.${item.furthestKind}`) })"
              />
              <UBadge
                :color="item.state === 'active' ? 'info' : 'neutral'"
                variant="outline"
                :label="item.outcome ? t(`huvela.recruiting.configuration.outcomes.${item.outcome}`) : t('huvela.recruiting.candidacies.states.active')"
              />
              <UBadge
                v-if="item.reasonCode"
                color="neutral"
                variant="outline"
                :label="t(`huvela.recruiting.configuration.close_reasons.${item.reasonCode}`)"
              />
            </span>
          </NuxtLink>
        </li>
      </ul>
    </template>
  </HuvelaRegion>
</template>
