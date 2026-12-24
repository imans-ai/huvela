<script setup lang="ts">
/**
 * For me › My journey ("Pages and navigation" `/huvela/me/journey`): the released Journeys I am the
 * subject of, as Phases with their Tasks (mine marked, each opening its Task page), and those where
 * I hold a Journey Role (the buddy), with my Tasks only. A phone-first list; a pre-hire's plan
 * opens with the hiring participation (ADR 0081).
 */
import { HuvelaNothingForYou, HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import { useMyJourneys } from './queries';
import type { MyJourney } from './types';

const { t } = useI18n();
const format = useTimeFormat();
const mine = useMyJourneys();
const link = resolveComponent('NuxtLink');

const phaseTitle = (phase: { title: string; titleKey?: string | null }) => (phase.titleKey ? t(phase.titleKey) : phase.title);
const itemsIn = (journey: MyJourney, phase: string) => journey.items.filter(item => item.phase === phase);
const asLabel = (journey: MyJourney) => (journey.as === 'subject'
  ? t(`huvela.journeys.engine.kinds.${journey.kind}`)
  : t('huvela.journeys.engine.mine.as_role', { role: journey.as, name: journey.personName ?? t('huvela.journeys.engine.hidden_name') }));
</script>

<template>
  <HuvelaRegion
    :query="mine"
    :empty="{ icon: 'i-lucide-route', title: t('huvela.journeys.engine.mine.empty_title'), description: t('huvela.journeys.engine.mine.empty_description') }"
  >
    <template #default="{ data }">
      <HuvelaNothingForYou
        v-if="!data.linked"
        :title="t('huvela.journeys.engine.mine.unlinked_title')"
        :description="t('huvela.journeys.engine.mine.unlinked_description')"
      />
      <div
        v-else
        class="flex flex-col gap-6"
      >
        <section
          v-for="journey in data.journeys"
          :key="journey.id"
          class="flex flex-col gap-3"
        >
          <ImansSectionHeader
            :title="asLabel(journey)"
            :description="journey.referenceDate ? t(`huvela.journeys.engine.board.reference.${journey.kind}`, { date: format.date(journey.referenceDate) }) : undefined"
          />
          <p class="text-sm text-muted">
            {{ t('huvela.journeys.engine.progress', { done: journey.progress.done, total: journey.progress.total }) }}
          </p>
          <div
            v-for="phase in journey.phases.filter((entry) => itemsIn(journey, entry.key).length > 0)"
            :key="phase.key"
            class="flex flex-col gap-1"
          >
            <h3 class="text-sm font-medium text-highlighted">
              {{ phaseTitle(phase) }}
            </h3>
            <ul
              role="list"
              class="flex flex-col divide-y divide-default"
            >
              <li
                v-for="item in itemsIn(journey, phase.key)"
                :key="item.key"
              >
                <component
                  :is="item.mine ? link : 'div'"
                  :to="item.mine ? item.link : undefined"
                  class="flex min-h-16 flex-col gap-1 py-3"
                >
                  <span class="flex items-center gap-2">
                    <UIcon
                      :name="item.taskState === 'done' ? 'i-lucide-circle-check' : item.taskState === 'open' ? 'i-lucide-circle' : 'i-lucide-circle-slash'"
                      class="size-5 shrink-0"
                      aria-hidden="true"
                    />
                    <span class="font-medium text-highlighted">{{ item.titleKey ? t(item.titleKey) : item.title }}</span>
                    <UBadge
                      v-if="item.mine && item.taskState === 'open'"
                      :label="t('huvela.journeys.engine.mine.yours')"
                      color="primary"
                      variant="subtle"
                    />
                  </span>
                  <span class="text-sm text-muted">
                    {{ t(`huvela.journeys.engine.task_states.${item.taskState}`) }}
                    <template v-if="item.dueOn">
                      · {{ t('huvela.journeys.engine.view.due', { date: format.date(item.dueOn) }) }}
                    </template>
                  </span>
                </component>
              </li>
            </ul>
          </div>
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
