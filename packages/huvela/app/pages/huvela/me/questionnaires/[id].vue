<script setup lang="ts">
/**
 * For me › Questionnaires › one Questionnaire: the viewer answers one admission. Before the
 * questions it says how the answers are stored (identified, confidential, or anonymous under the
 * promise of a survey or of a rater group, with its minimum group size); after
 * sending, or when the collection has closed, it says so instead of showing the form.
 */
import { IDENTITY_MODE_ICONS, QuestionnaireRenderer, localized, promiseKeys, refusedItems, useAdmission, useSubmitAnswers } from '../../../../kernel/questionnaire';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.me', to: '/huvela/me' },
    { labelKey: 'huvela.questionnaire.nav.mine', to: '/huvela/me/questionnaires' },
    { labelKey: 'huvela.questionnaire.answer.breadcrumb', dynamic: true },
  ],
  permission: 'huvela.self.use',
});

const { t, locale } = useI18n();
const route = useRoute();
const id = computed(() => String(route.params.id));
const admission = useAdmission(id);
const submit = useSubmitAnswers(id);
/** An idempotency key per opened form, so a repeated click sends the answers once. */
const idempotencyKey = crypto.randomUUID();
const sent = ref(false);

const title = computed(() => (admission.data ? localized(admission.data.definition.title, locale.value) : undefined));
const refused = computed(() => refusedItems(submit.fields));

async function send(answers: Record<string, unknown>) {
  const result = await submit.run({ answers }, { idempotencyKey });
  if (result) sent.value = true;
}
</script>

<template>
  <ImansPage
    id="huvela-me-questionnaire"
    width="narrow"
    :title="title"
  >
    <HuvelaRegion
      :query="admission"
      :not-found="{ icon: 'i-lucide-clipboard-x', title: t('huvela.questionnaire.answer.not_found.title'), description: t('huvela.questionnaire.answer.not_found.description'), actionLabel: t('huvela.questionnaire.answer.back'), actionTo: '/huvela/me/questionnaires' }"
    >
      <template #default="{ data }">
        <ImansEmptyState
          v-if="sent || data.state === 'answered'"
          icon="i-lucide-circle-check-big"
          :heading-level="2"
          :title="t('huvela.questionnaire.answer.done.title')"
          :description="t(`huvela.questionnaire.answer.done.${data.identityMode}`)"
          :action-label="t('huvela.questionnaire.answer.back')"
          action-to="/huvela/me/questionnaires"
        />
        <ImansEmptyState
          v-else-if="!data.open"
          icon="i-lucide-calendar-x"
          :heading-level="2"
          :title="t('huvela.questionnaire.answer.closed.title')"
          :description="t('huvela.questionnaire.answer.closed.description')"
          :action-label="t('huvela.questionnaire.answer.back')"
          action-to="/huvela/me/questionnaires"
        />
        <div
          v-else
          class="flex flex-col gap-6"
        >
          <UAlert
            color="info"
            variant="subtle"
            :icon="IDENTITY_MODE_ICONS[data.identityMode]"
            :title="t(promiseKeys(data).title)"
            :description="t(promiseKeys(data).notice, { minimum: data.minGroupSize })"
          />
          <ImansFormError
            v-if="submit.message && refused.length === 0"
            :message="submit.message"
          />
          <QuestionnaireRenderer
            :definition="data.definition"
            :admission-id="data.id"
            :pending="submit.pending"
            :refused="refused"
            @submit="send"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
