<script setup lang="ts">
/**
 * Assisted intake (`/huvela/services/new`; ADR 0093): a Desk Agent records what a person asks at
 * the counter, by phone or on paper. Pick the person, the Service (those open to agents), how they
 * asked, and type the answers they give. The person is the requester and the agent the opener; the
 * Request Origin follows from "how they asked". The agent's Grant must cover the person for the
 * Service's Data Class. On success the request's Desk page opens.
 */
import { computed, ref, watch } from 'vue';
import { PersonPicker } from '../../../areas/people';
import {
  ASSISTED_CHANNELS, type AssistedChannel, type FormState, ServiceFormFields, answersOf, deskServiceName, formState, missingAnswers, useIntakeServices,
  useSubmitRequest,
} from '../../../areas/services';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.services.nav.desk', to: '/huvela/services' }, { labelKey: 'huvela.services.breadcrumbs.new_request' }],
  permission: 'huvela.services.handle',
});

const { t, locale } = useI18n();
const toast = useToast();
const services = useIntakeServices();
const submit = useSubmitRequest('desk');

const personId = ref<string | null>(null);
const relationshipId = ref<string | null>(null);
const serviceKey = ref<string | undefined>(undefined);
const channel = ref<(typeof ASSISTED_CHANNELS)[number]>('counter');
const state = ref<FormState>({});
const invalid = ref<string[]>([]);
const failure = ref<string | null>(null);
const idempotencyKey = ref(crypto.randomUUID());

const serviceItems = computed(() => (services.data?.items ?? []).map(item => ({ value: item.key, label: deskServiceName(item.labels, locale.value, t) })));
const chosen = computed(() => services.data?.items.find(item => item.key === serviceKey.value) ?? null);
const channelItems = computed(() => ASSISTED_CHANNELS.map(item => ({ value: item, label: t(`huvela.services.requests.origins.${item}`) })));

watch(chosen, (service) => {
  state.value = service ? formState(service.form) : {};
  invalid.value = [];
});

async function send() {
  const service = chosen.value;
  failure.value = null;
  if (!service || !relationshipId.value) {
    failure.value = t('huvela.services.requests.form.answer_required');
    return;
  }
  invalid.value = missingAnswers(service.form, state.value);
  if (invalid.value.length > 0) {
    failure.value = t('huvela.services.requests.form.answer_required');
    return;
  }
  const sent = await submit.run({
    serviceKey: service.key,
    answers: answersOf(service.form, state.value),
    onBehalfOfRelationshipId: relationshipId.value,
    channel: ASSISTED_CHANNELS.find((item): item is AssistedChannel => item === channel.value) ?? 'counter',
  }, { idempotencyKey: idempotencyKey.value });
  if (!sent) {
    failure.value = submit.message ?? null;
    invalid.value = submit.fields.filter(field => field.startsWith('answers.')).map(field => field.slice('answers.'.length));
    return;
  }
  toast.add({ title: t('huvela.services.requests.intake.sent', { protocol: sent.protocol }), color: 'success', icon: 'i-lucide-check' });
  await navigateTo(`/huvela/services/requests/${sent.id}`);
}
</script>

<template>
  <ImansPage
    id="huvela-services-new"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-user-plus"
        :title="t('huvela.services.requests.intake.title')"
        :description="t('huvela.services.requests.intake.description')"
      />
    </template>
    <HuvelaRegion
      :query="services"
      :empty="{
        icon: 'i-lucide-life-buoy',
        title: t('huvela.services.requests.intake.no_services.title'),
        description: t('huvela.services.requests.intake.no_services.description'),
      }"
    >
      <template #default>
        <form
          id="huvela-services-intake"
          class="flex flex-col gap-6"
          @submit.prevent="send"
        >
          <ImansFormError
            v-if="failure"
            :message="failure"
          />
          <UFormField
            name="onBehalfOfRelationshipId"
            :label="t('huvela.services.requests.intake.person')"
            required
          >
            <PersonPicker
              v-model="personId"
              :label="t('huvela.services.requests.intake.person')"
              @select="item => relationshipId = item?.relationshipId ?? null"
            />
          </UFormField>
          <UFormField
            name="serviceKey"
            :label="t('huvela.services.requests.intake.service')"
            required
          >
            <USelect
              v-model="serviceKey"
              class="w-full"
              :items="serviceItems"
              :placeholder="t('huvela.services.requests.intake.service_placeholder')"
            />
          </UFormField>
          <UFormField
            name="channel"
            :label="t('huvela.services.requests.intake.channel')"
            required
          >
            <URadioGroup
              v-model="channel"
              :items="channelItems"
              orientation="horizontal"
            />
          </UFormField>
          <ServiceFormFields
            v-if="chosen"
            v-model="state"
            :form="chosen.form"
            :invalid="invalid"
          />
          <UButton
            type="submit"
            class="self-end"
            icon="i-lucide-save"
            :label="t('huvela.services.requests.intake.send')"
            :loading="submit.pending"
          />
        </form>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
