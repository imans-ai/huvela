<script setup lang="ts">
/**
 * One Service (`/huvela/me/services/[serviceKey]`). A Linked Service sends the person to its
 * owner's page, replacing this one in the history so that Back returns to the catalogue. A Desk
 * Service (`services.<code>`) shows its form here: the questions, a notice that a confidential
 * Service is not anonymous, "save and finish later" (kept on the server for seven days, never in
 * the browser) and "send", which opens the request's own page. A manager's Service about a team
 * member asks which report first. A Service the person may not use reads as not found. Phone first:
 * one column, full-width controls.
 */
import { computed, ref, watch } from 'vue';
import { PersonPicker } from '../../../../areas/people';
import {
  type FormState, answersOf, deskServiceName, formState, localized, missingAnswers, useFollowUp, useSaveDraft, useService, useServiceForm, useSubmitRequest,
  ArticleLinks, ServiceFormFields,
} from '../../../../areas/services';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.services.nav.my_services', to: '/huvela/me/services' }, { labelKey: 'huvela.services.breadcrumbs.service' }],
  permission: 'huvela.self.use',
});

const { t, locale } = useI18n();
const toast = useToast();
const route = useRoute();
const key = computed(() => String(route.params.serviceKey ?? ''));
const isDesk = /^services\.[a-z][a-z0-9_]*$/.test(key.value);
const notFound = {
  icon: 'i-lucide-life-buoy',
  title: t('huvela.services.offer.service.not_found.title'),
  description: t('huvela.services.offer.service.not_found.description'),
};

// A Linked Service: go to its owner's page.
const linked = isDesk ? null : useService(key);
if (linked) {
  watch(() => linked.data, async (view) => {
    if (view) await navigateTo(view.href, { replace: true });
  }, { immediate: true });
}

// A Desk Service: its form.
const form = isDesk ? useServiceForm(key) : null;
const state = ref<FormState>({});
const relationshipId = ref<string | undefined>(undefined);
const aboutPerson = ref<string | null>(null);
const aboutRelationship = ref<string | null>(null);
const invalid = ref<string[]>([]);
const failure = ref<string | null>(null);
const idempotencyKey = ref(crypto.randomUUID());
const submit = useSubmitRequest('mine');
const followUpId = computed(() => typeof route.query.followUp === 'string' ? route.query.followUp : '');
const followUp = useFollowUp(followUpId);
const saveDraft = useSaveDraft(key);

const view = computed(() => form?.data);
const aboutReport = computed(() => !!view.value && !view.value.openers.includes('self') && view.value.openers.includes('manager_about'));
const relationshipItems = computed(() => (view.value?.relationships ?? []).map((item, index) => ({ value: item.relationshipId, label: t('huvela.services.requests.form.relationship_n', { number: index + 1 }) })));

watch(view, (loaded) => {
  if (!loaded) return;
  state.value = formState(loaded.form, loaded.draft?.answers ?? {});
  relationshipId.value = loaded.draft?.relationshipId ?? loaded.relationships[0]?.relationshipId ?? undefined;
}, { immediate: true });

async function send() {
  const loaded = view.value;
  if (!loaded) return;
  failure.value = null;
  invalid.value = missingAnswers(loaded.form, state.value);
  if (invalid.value.length > 0 || (!followUpId.value && aboutReport.value && !aboutRelationship.value)) {
    failure.value = t('huvela.services.requests.form.answer_required');
    return;
  }
  const answers = answersOf(loaded.form, state.value);
  const command = followUpId.value ? followUp : submit;
  const sent = followUpId.value
    ? await followUp.run({ answers, relationshipId: relationshipId.value }, {
        expectedVersion: Number(route.query.version), idempotencyKey: idempotencyKey.value,
      })
    : await submit.run({
        serviceKey: loaded.key,
        answers,
        ...(aboutReport.value ? { subjectRelationshipId: aboutRelationship.value } : { relationshipId: relationshipItems.value.length > 1 ? relationshipId.value ?? null : null }),
      }, { idempotencyKey: idempotencyKey.value });
  if (!sent) {
    failure.value = command.message ?? null;
    invalid.value = command.fields.filter(field => field.startsWith('answers.')).map(field => field.slice('answers.'.length));
    return;
  }
  toast.add({ title: t('huvela.services.requests.form.sent', { protocol: sent.protocol }), color: 'success', icon: 'i-lucide-check' });
  await navigateTo(`/huvela/me/requests/${sent.id}`);
}

async function keep() {
  const loaded = view.value;
  if (!loaded) return;
  const saved = await saveDraft.run({ answers: answersOf(loaded.form, state.value), relationshipId: relationshipItems.value.length > 1 ? relationshipId.value ?? null : null }, loaded.draft ? { expectedVersion: loaded.draft.version } : {});
  if (!saved) {
    failure.value = saveDraft.message ?? null;
    return;
  }
  toast.add({ title: t('huvela.services.requests.form.draft_saved'), color: 'success', icon: 'i-lucide-save' });
  await form?.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-me-services-serviceKey"
    width="medium"
  >
    <HuvelaRegion
      v-if="linked"
      :query="linked"
      :not-found="notFound"
    >
      <template #default>
        <p class="text-sm text-muted">
          {{ t('huvela.services.offer.service.opening') }}
        </p>
      </template>
    </HuvelaRegion>
    <HuvelaRegion
      v-else-if="form"
      :query="form"
      :not-found="notFound"
    >
      <template #default="{ data }">
        <form
          id="huvela-service-request-form"
          class="flex flex-col gap-6"
          @submit.prevent="send"
        >
          <header class="flex flex-col gap-2">
            <h2 class="font-heading text-xl font-medium text-highlighted">
              {{ deskServiceName(data.labels, locale, t) }}
            </h2>
            <p
              v-if="localized(data.summaries, locale)"
              class="text-sm text-muted"
            >
              {{ localized(data.summaries, locale) }}
            </p>
          </header>
          <UAlert
            v-if="data.restricted"
            color="info"
            variant="subtle"
            icon="i-lucide-shield"
            :description="t('huvela.services.requests.form.restricted')"
          />
          <ImansFormError
            v-if="failure"
            :message="failure"
          />
          <UFormField
            v-if="aboutReport"
            name="subjectRelationshipId"
            :label="t('huvela.services.requests.form.about_report')"
            required
          >
            <PersonPicker
              v-model="aboutPerson"
              :label="t('huvela.services.requests.form.about_report')"
              @select="item => aboutRelationship = item?.relationshipId ?? null"
            />
          </UFormField>
          <UFormField
            v-else-if="relationshipItems.length > 1"
            name="relationshipId"
            :label="t('huvela.services.requests.form.relationship')"
            required
          >
            <USelect
              v-model="relationshipId"
              class="w-full"
              :items="relationshipItems"
            />
          </UFormField>
          <ServiceFormFields
            v-model="state"
            :form="data.form"
            :invalid="invalid"
          />
          <ArticleLinks
            :service-key="data.key"
            :relationship-id="relationshipId"
          />
          <div class="flex flex-col gap-3 @3xl:flex-row @3xl:justify-end">
            <UButton
              v-if="!aboutReport"
              variant="outline"
              color="neutral"
              icon="i-lucide-save"
              :label="t('huvela.services.requests.form.save_draft')"
              :loading="saveDraft.pending"
              block
              class="@3xl:w-auto"
              @click="keep"
            />
            <UButton
              type="submit"
              icon="i-lucide-send"
              :label="t('huvela.services.requests.form.send')"
              :loading="submit.pending || followUp.pending"
              block
              class="@3xl:w-auto"
            />
          </div>
        </form>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
