<script setup lang="ts">
/**
 * The Feedback section of My team › Growth: the requests the viewer made about their reports, each
 * invitation's state as of today, and, per report, the Feedback the viewer reads as their manager
 * today. "Ask about a report" offers the viewer's current direct reports. One column on a phone; no
 * tables.
 */
import { computed, ref } from 'vue';
import { useMyTeam } from '../../people';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';
import FeedbackRequestForm from './FeedbackRequestForm.vue';
import { useFeedbackRequests } from './queries';
import ReportFeedbackList from './ReportFeedbackList.vue';

const { t } = useI18n();
const format = useTimeFormat();
const requests = useFeedbackRequests();
const team = useMyTeam();
const asking = ref(false);
const shown = ref<string | null>(null);

const aboutReports = computed(() => (requests.data?.asked ?? []).filter(item => item.askedAs === 'manager'));
const reports = computed(() => (team.data?.reports ?? []).map(entry => ({ personId: entry.personId, relationshipId: entry.relationshipId, name: entry.name })));

function toggle(personId: string) {
  shown.value = shown.value === personId ? null : personId;
}
</script>

<template>
  <section
    class="flex flex-col gap-4"
    aria-labelledby="team-growth-feedback"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2
        id="team-growth-feedback"
        class="font-heading text-lg font-semibold text-highlighted"
      >
        {{ t('huvela.performance.feedback.team.title') }}
      </h2>
      <UButton
        v-if="reports.length > 0"
        icon="i-lucide-message-circle-question"
        :label="t('huvela.performance.feedback.team.ask')"
        @click="asking = true"
      />
    </div>
    <HuvelaRegion
      :query="requests"
      :empty="{ icon: 'i-lucide-messages-square', title: t('huvela.performance.feedback.team.empty_title'), description: t('huvela.performance.feedback.team.empty_description') }"
    >
      <template #default>
        <p
          v-if="aboutReports.length === 0"
          class="text-sm text-muted"
        >
          {{ t('huvela.performance.feedback.team.empty_description') }}
        </p>
        <ul
          v-else
          role="list"
          class="flex flex-col gap-3"
        >
          <li
            v-for="item in aboutReports"
            :key="item.id"
            class="flex flex-col gap-3 rounded-md border border-default bg-default p-4"
          >
            <div class="flex flex-col gap-1">
              <h3 class="font-heading text-base font-medium text-highlighted">
                {{ t('huvela.performance.feedback.requests.about', { name: item.subject.name ?? t('huvela.performance.feedback.card.someone') }) }}
              </h3>
              <p
                v-if="item.prompt"
                class="text-sm text-default"
              >
                {{ item.prompt }}
              </p>
              <p class="text-sm text-muted">
                {{ t(`huvela.performance.feedback.request_states.${item.state}`) }} · {{ t('huvela.performance.feedback.invitations.due', { date: format.date(item.dueOn) }) }}
              </p>
            </div>
            <ul class="flex flex-col gap-1 text-sm">
              <li
                v-for="invitation in item.invitations"
                :key="invitation.id"
              >
                <span class="text-highlighted">{{ invitation.invitee.name ?? t('huvela.performance.feedback.card.someone') }}</span>
                · {{ t(`huvela.performance.feedback.invitation_states.${invitation.state}`) }}
                <span
                  v-if="invitation.declineReason"
                  class="text-muted"
                > · {{ invitation.declineReason }}</span>
              </li>
            </ul>
            <UButton
              class="self-start"
              color="neutral"
              variant="outline"
              :icon="shown === item.subject.personId ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
              :label="shown === item.subject.personId ? t('huvela.performance.feedback.team.hide') : t('huvela.performance.feedback.team.show')"
              :aria-expanded="shown === item.subject.personId"
              @click="toggle(item.subject.personId)"
            />
            <ReportFeedbackList
              v-if="shown === item.subject.personId"
              :person-id="item.subject.personId"
              :name="item.subject.name ?? t('huvela.performance.feedback.card.someone')"
            />
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <FeedbackRequestForm
      v-model:open="asking"
      :reports="reports"
      @requested="requests.refresh"
    />
  </section>
</template>
