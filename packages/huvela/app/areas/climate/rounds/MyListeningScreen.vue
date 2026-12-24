<script setup lang="ts">
/**
 * For me › Listening (`/huvela/me/listening`): the viewer's open survey invitations, each with its
 * minutes, closing date and what anonymity means for it (no name stored with the answers, results
 * only for groups of at least N, shared by the promised date), opening the questionnaire kernel's
 * answering page. Large rows, one column under `@3xl`, no table. Below them, the notes the viewer's
 * countries add to a survey's introduction (in Brazil, the ethics channel for reports and CVV 188)
 * and the Speak-up doors.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import MyClimatePlans from '../plans/MyClimatePlans.vue';
import { localized } from '../surveys/model';
import { useMyInvitations } from './queries';
import SpeakUp from './SpeakUp.vue';

const { t, locale } = useI18n();
const format = useTimeFormat();
const invitations = useMyInvitations();
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t('huvela.climate.rounds.mine.title')"
      :description="t('huvela.climate.rounds.mine.description')"
      :level="2"
    />
    <HuvelaRegion
      :query="invitations"
      :empty="{ icon: 'i-lucide-message-circle-heart', title: t('huvela.climate.rounds.mine.empty_title'), description: t('huvela.climate.rounds.mine.empty_description') }"
    >
      <template #default="{ data: rows }">
        <div class="flex flex-col gap-3">
          <ul class="flex flex-col gap-2">
            <li
              v-for="invitation in rows"
              :key="invitation.admissionId"
            >
              <NuxtLink
                :to="`/huvela/me/questionnaires/${invitation.admissionId}`"
                class="flex min-h-16 flex-col gap-2 rounded-md border border-default p-4 hover:bg-elevated"
              >
                <span class="flex flex-col gap-1 @3xl:flex-row @3xl:items-center @3xl:justify-between">
                  <span class="font-medium text-highlighted">{{ localized(invitation.title, locale) }}</span>
                  <span class="text-sm text-muted">
                    {{ t('huvela.climate.surveys.minutes', { count: invitation.minutes }, invitation.minutes) }} · {{ t('huvela.climate.rounds.mine.until', { date: format.instant(invitation.closesAt) }) }}
                  </span>
                </span>
                <span class="text-sm text-default">{{ localized(invitation.purpose, locale) }}</span>
                <span
                  v-if="invitation.planLine"
                  class="text-sm text-default"
                >{{ t('huvela.climatePlans.invitation', { completed: invitation.planLine.completed, notPursued: invitation.planLine.notPursued }) }}</span>
                <span class="flex items-start gap-2 text-sm text-muted">
                  <UIcon
                    :name="invitation.identityMode === 'anonymous' ? 'i-lucide-shield-check' : 'i-lucide-user-round'"
                    class="mt-1 size-4 shrink-0"
                  />
                  <span>{{ invitation.identityMode === 'anonymous'
                    ? t('huvela.climate.rounds.mine.anonymous', { minimum: invitation.minimum ?? 5, date: format.date(invitation.shareOn) })
                    : t('huvela.climate.rounds.mine.identified') }}</span>
                </span>
                <span
                  v-if="invitation.identityMode === 'anonymous'"
                  class="text-sm text-muted"
                >{{ t('huvela.climateComments.warning') }}</span>
              </NuxtLink>
            </li>
          </ul>
          <UAlert
            v-for="note in rows[0]?.introNoteKeys ?? []"
            :key="note"
            color="neutral"
            variant="subtle"
            icon="i-lucide-life-buoy"
            :description="t(note)"
          />
        </div>
      </template>
    </HuvelaRegion>
  </section>
  <MyClimatePlans />
  <SpeakUp />
</template>
