<script setup lang="ts">
/**
 * Talent › Feedback moderation (`/huvela/performance/feedback`): the reported Feedback the
 * moderator's Grants reach, oldest report first. Only these items open, and every opening is in the
 * access log. Each shows its text, its reports (reason, note, whether the recipient or a manager
 * reported; never who) and three outcomes: dismiss the reports, redact the text, or withdraw the
 * item; the reporters and the author are told. Below, for holders of `huvela.performance.view`, the
 * counts of the last 90 days, withheld below five people: HR sees counts, never content. The
 * Inbox's link (`?item=<id>`) marks its item. One column on a phone.
 */
import { computed, ref } from 'vue';
import { type ModerationItem, type ModerationOutcome, partsOf, useFeedbackCounts, useModerate, useModerationQueue } from '../../../areas/performance';
import { useAccess } from '../../../kernel/access';
import { HuvelaRegion } from '../../../kernel/screens';
import { useTimeFormat } from '../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.performance.nav.overview', to: '/huvela/performance' }, { labelKey: 'huvela.performance.feedback.moderation.title' }],
  permission: 'huvela.performance.moderate',
});

const { t } = useI18n();
const route = useRoute();
const toast = useToast();
const format = useTimeFormat();
const access = useAccess();
const queue = useModerationQueue();
const deciding = ref<ModerationItem | null>(null);
const outcome = ref<ModerationOutcome>('dismissed');
const reason = ref('');
const formError = ref<string | null>(null);
const open = ref(false);
const command = useModerate(() => deciding.value?.itemId ?? '');
const formId = 'performance-feedback-moderation';

/** The viewer's own calendar day, as a local date. */
const isoDay = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
const period = computed(() => {
  const to = new Date();
  const from = new Date(to.getFullYear(), to.getMonth(), to.getDate() - 89);
  return { from: isoDay(from), to: isoDay(to) };
});
const showsCounts = computed(() => access.mayOpen('huvela.performance.view'));
const counts = useFeedbackCounts(period);

function decide(item: ModerationItem, choice: ModerationOutcome) {
  deciding.value = item;
  outcome.value = choice;
  reason.value = '';
  formError.value = null;
  open.value = true;
}

async function onSubmit() {
  if (!deciding.value) return;
  const done = await command.run({ outcome: outcome.value, reason: reason.value.trim() || null });
  if (!done) {
    formError.value = command.message ?? null;
    return;
  }
  open.value = false;
  toast.add({ title: t(`huvela.performance.feedback.moderation.done.${outcome.value}`), color: 'success', icon: 'i-lucide-check' });
  await queue.refresh();
}

const countLabel = (value: number | null) => (value === null ? t('huvela.performance.feedback.counts.withheld') : String(value));
</script>

<template>
  <ImansPage
    id="huvela-performance-feedback"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-shield-alert"
        :title="t('huvela.performance.feedback.moderation.title')"
        :description="t('huvela.performance.feedback.moderation.description')"
      />
    </template>
    <div class="flex flex-col gap-8">
      <HuvelaRegion
        :query="queue"
        :empty="{ icon: 'i-lucide-shield-check', title: t('huvela.performance.feedback.moderation.empty_title'), description: t('huvela.performance.feedback.moderation.empty_description') }"
      >
        <template #default="{ data }">
          <ul
            role="list"
            class="flex flex-col gap-4"
          >
            <li
              v-for="item in data.items"
              :id="`moderation-${item.itemId}`"
              :key="item.itemId"
              class="flex flex-col gap-3 rounded-md border border-default bg-default p-4"
              :class="route.query.item === item.itemId ? 'border-primary' : ''"
            >
              <h2 class="font-heading text-base font-medium text-highlighted">
                {{ t('huvela.performance.feedback.card.between', { author: item.feedback.author.name ?? t('huvela.performance.feedback.card.someone'), recipient: item.feedback.recipient.name ?? t('huvela.performance.feedback.card.someone') }) }}
              </h2>
              <p class="text-sm text-muted">
                <time :datetime="item.feedback.sentAt">{{ format.instant(item.feedback.sentAt, { dateStyle: 'medium' }) }}</time>
                · {{ t(`huvela.performance.feedback.visibility_short.${item.feedback.visibility}`) }}
              </p>
              <dl class="flex flex-col gap-2">
                <div
                  v-for="entry in partsOf(item.feedback.framework, item.feedback.body)"
                  :key="entry.part"
                  class="flex flex-col gap-1"
                >
                  <dt
                    v-if="item.feedback.framework !== 'none'"
                    class="text-sm font-medium text-highlighted"
                  >
                    {{ t(`huvela.performance.feedback.parts.${entry.part}`) }}
                  </dt>
                  <dd class="whitespace-pre-line">
                    {{ entry.text }}
                  </dd>
                </div>
              </dl>
              <ul class="flex flex-col gap-1 text-sm">
                <li
                  v-for="report in item.reports"
                  :key="report.id"
                >
                  <span class="font-medium text-highlighted">{{ t(`huvela.performance.feedback.report.reasons.${report.reason}`) }}</span>
                  · {{ t(`huvela.performance.feedback.moderation.by.${report.by}`) }}
                  <span v-if="report.note"> · {{ report.note }}</span>
                  <span class="text-muted"> · {{ format.instant(report.reportedAt, { dateStyle: 'medium', timeStyle: 'short' }) }}</span>
                </li>
              </ul>
              <div class="flex flex-wrap gap-2">
                <UButton
                  icon="i-lucide-check"
                  color="neutral"
                  variant="outline"
                  :label="t('huvela.performance.feedback.moderation.outcomes.dismissed')"
                  @click="decide(item, 'dismissed')"
                />
                <UButton
                  icon="i-lucide-eraser"
                  color="neutral"
                  variant="outline"
                  :label="t('huvela.performance.feedback.moderation.outcomes.redacted')"
                  @click="decide(item, 'redacted')"
                />
                <UButton
                  icon="i-lucide-eye-off"
                  color="error"
                  :label="t('huvela.performance.feedback.moderation.outcomes.withdrawn')"
                  @click="decide(item, 'withdrawn')"
                />
              </div>
            </li>
          </ul>
        </template>
      </HuvelaRegion>

      <section
        v-if="showsCounts"
        class="flex flex-col gap-3"
        :aria-label="t('huvela.performance.feedback.counts.title')"
      >
        <ImansSectionHeader
          :title="t('huvela.performance.feedback.counts.title')"
          :description="t('huvela.performance.feedback.counts.description')"
        />
        <HuvelaRegion :query="counts">
          <template #default="{ data }">
            <dl class="grid grid-cols-1 gap-3 @3xl:grid-cols-2">
              <div class="flex flex-col gap-1 rounded-md border border-default p-4">
                <dt class="text-sm text-muted">
                  {{ t('huvela.performance.feedback.counts.received') }}
                </dt>
                <dd class="font-heading text-lg font-semibold text-highlighted">
                  {{ countLabel(data.received.items) }}
                </dd>
                <dd class="text-sm text-muted">
                  {{ data.received.people === null ? t('huvela.performance.feedback.counts.withheld_help', { minimum: data.minimum }) : t('huvela.performance.feedback.counts.people', { count: data.received.people }, data.received.people) }}
                </dd>
              </div>
              <div class="flex flex-col gap-1 rounded-md border border-default p-4">
                <dt class="text-sm text-muted">
                  {{ t('huvela.performance.feedback.counts.given') }}
                </dt>
                <dd class="font-heading text-lg font-semibold text-highlighted">
                  {{ countLabel(data.given.items) }}
                </dd>
                <dd class="text-sm text-muted">
                  {{ data.given.people === null ? t('huvela.performance.feedback.counts.withheld_help', { minimum: data.minimum }) : t('huvela.performance.feedback.counts.people', { count: data.given.people }, data.given.people) }}
                </dd>
              </div>
            </dl>
          </template>
        </HuvelaRegion>
      </section>
    </div>

    <ImansFormSlideover
      v-model:open="open"
      :title="t(`huvela.performance.feedback.moderation.confirm.${outcome}`)"
      :form-id="formId"
      :submit-label="t(`huvela.performance.feedback.moderation.outcomes.${outcome}`)"
      :loading="command.pending"
      :dirty="reason.trim().length > 0"
    >
      <template #intro>
        {{ t(`huvela.performance.feedback.moderation.intro.${outcome}`) }}
      </template>
      <form
        :id="formId"
        class="flex flex-col gap-4"
        @submit.prevent="onSubmit"
      >
        <ImansFormError
          v-if="formError"
          :message="formError"
        />
        <UFormField
          name="reason"
          :label="t('huvela.performance.feedback.moderation.reason')"
        >
          <UTextarea
            v-model="reason"
            class="w-full"
            :maxlength="500"
          />
        </UFormField>
      </form>
    </ImansFormSlideover>
  </ImansPage>
</template>
