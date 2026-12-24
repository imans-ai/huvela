<script setup lang="ts">
/**
 * Answers one review form (`/huvela/me/performance/forms/[raterId]`): the viewer's self form or the
 * form they write about a report. One section per screen on a phone, the long form from `@3xl`;
 * answers are saved on the server as a draft. After sending, the page says so and, while the review
 * still collects, lets the author take it back. Another person's form is "not found".
 */
import { computed, ref } from 'vue';
import { DECLINE_REASONS, type DeclineReason } from '../../../../../areas/performance';
import { ReviewFormRunner, useFormCommands, useReviewForm } from '../../../../../areas/performance';
import { HuvelaRegion } from '../../../../../kernel/screens';
import { useTimeFormat } from '../../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.performance.nav.my_performance', to: '/huvela/me/performance' }, { labelKey: 'huvela.performance.breadcrumbs.form' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const route = useRoute();
const format = useTimeFormat();
const raterId = computed(() => String(route.params.raterId));
const screen = useReviewForm(raterId);
const commands = useFormCommands(raterId);
const declineReason = ref<DeclineReason | undefined>();
const reasons = computed(() => DECLINE_REASONS.map(value => ({ value, label: t(`huvela.performance.anonymous.reasons.${value}`) })));

async function acknowledgeNotice(): Promise<void> {
  if (await commands.notice.run({})) await screen.refresh();
}

async function declineRating(): Promise<void> {
  if (declineReason.value && await commands.declineRating.run({ reason: declineReason.value })) await screen.refresh();
}

async function reopen(): Promise<void> {
  const done = await commands.reopen.run({});
  if (done) await screen.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-performance-form"
    width="medium"
  >
    <HuvelaRegion
      :query="screen"
      :not-found="{ title: t('huvela.performance.form.not_found.title'), description: t('huvela.performance.form.not_found.description') }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <header class="flex flex-col gap-1">
            <h2 class="font-heading text-lg font-semibold text-highlighted">
              {{ data.relation === 'self' ? t('huvela.performance.form.self_title') : t('huvela.performance.form.about_title', { name: data.reviewee }) }}
            </h2>
            <p class="text-sm text-muted">
              {{ data.cycleName }} · {{ t('huvela.performance.me.due', { date: format.date(data.due) }) }}
            </p>
          </header>
          <UAlert
            v-if="data.returnedReason && data.editable"
            color="warning"
            variant="subtle"
            icon="i-lucide-undo-2"
            :title="t('huvela.performance.form.returned_title')"
            :description="data.returnedReason"
          />
          <UAlert
            v-if="data.state === 'submitted'"
            color="success"
            variant="subtle"
            icon="i-lucide-circle-check"
            :title="t('huvela.performance.form.sent_title')"
            :description="t('huvela.performance.form.sent_description')"
            :actions="data.reopenable ? [{ label: t('huvela.performance.form.reopen'), color: 'neutral', variant: 'outline', onClick: reopen }] : []"
          />
          <UAlert
            v-else-if="!data.editable && !(data.notice && !data.notice.acknowledged && data.state === 'invited' && data.reviewState === 'collecting')"
            color="neutral"
            variant="subtle"
            icon="i-lucide-lock"
            :title="t('huvela.performance.form.closed_title')"
            :description="t('huvela.performance.form.closed_description', { date: format.date(data.cutoff) })"
          />
          <section
            v-if="data.notice && !data.notice.acknowledged && data.state === 'invited' && data.reviewState === 'collecting'"
            class="flex flex-col gap-4"
          >
            <h3 class="font-heading text-base font-semibold text-highlighted">
              {{ t('huvela.performance.anonymous.noticeTitle') }}
            </h3>
            <p>{{ t('huvela.performance.anonymous.noticeBody') }}</p>
            <p>{{ t(`huvela.performance.anonymous.${data.notice.commentsToReviewee}`) }}</p>
            <UButton
              class="min-h-16 justify-center"
              :loading="commands.notice.pending"
              :label="t('huvela.performance.anonymous.understood')"
              @click="acknowledgeNotice"
            />
            <UFormField :label="t('huvela.performance.anonymous.declineReason')">
              <USelect
                v-model="declineReason"
                class="w-full"
                :items="reasons"
              />
            </UFormField>
            <UButton
              class="min-h-16 justify-center"
              variant="outline"
              :disabled="!declineReason"
              :loading="commands.declineRating.pending"
              :label="t('huvela.performance.anonymous.decline')"
              @click="declineRating"
            />
            <ImansFormError :message="commands.notice.message ?? commands.declineRating.message ?? null" />
          </section>
          <ReviewFormRunner
            v-if="!data.notice || data.editable"
            :key="`${data.raterId}-${data.version}-${data.state}`"
            :screen="data"
            @submitted="screen.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
