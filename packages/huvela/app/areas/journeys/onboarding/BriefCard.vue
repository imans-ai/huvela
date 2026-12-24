<script setup lang="ts">
/**
 * The First-day Brief of an onboarding: when and where to arrive, whom to ask for, what to bring,
 * the agenda and the support channels. The newcomer sees it once it is released; the manager or HR
 * fills it and releases it, which tells the newcomer; the buddy reads it.
 */
import { computed, ref } from 'vue';
import { useTimeFormat } from '../../../kernel/time';
import BriefForm from './BriefForm.vue';
import { useOnboardingCommands } from './queries';
import type { OnboardingView } from './types';

const props = defineProps<{ onboarding: OnboardingView }>();
const emit = defineEmits<{ changed: [] }>();

const { t } = useI18n();
const format = useTimeFormat();
const commands = useOnboardingCommands();
const editing = ref(false);
const message = ref<string | null>(null);

const brief = computed(() => props.onboarding.brief);
const released = computed(() => Boolean(brief.value?.releasedAt));

/** Each filled field as a label and its text, in the order a newcomer reads them. */
const rows = computed(() => {
  const value = brief.value;
  if (!value) return [];
  const arrival = value.arrivalTime
    ? (value.timeZone ? t('huvela.journeys.onboarding.brief.arrival_in_zone', { time: value.arrivalTime, zone: value.timeZone }) : value.arrivalTime)
    : null;
  const contact = [value.contactName, value.contactNote].filter((part): part is string => !!part).join(' · ') || null;
  return [
    { key: 'arrival', label: t('huvela.journeys.onboarding.brief.arrival_time'), text: arrival },
    { key: 'place', label: t('huvela.journeys.onboarding.brief.place'), text: value.place },
    { key: 'link', label: t('huvela.journeys.onboarding.brief.link'), text: value.link, link: true },
    { key: 'contact', label: t('huvela.journeys.onboarding.brief.contact'), text: contact },
    { key: 'bring', label: t('huvela.journeys.onboarding.brief.what_to_bring'), text: value.whatToBring },
    { key: 'agenda', label: t('huvela.journeys.onboarding.brief.agenda'), text: value.agenda },
    { key: 'support', label: t('huvela.journeys.onboarding.brief.support'), text: value.support },
  ].filter(row => row.text !== null);
});

async function release(): Promise<void> {
  if (!brief.value) return;
  message.value = null;
  const done = await commands.releaseBrief.run({ journeyId: props.onboarding.journeyId }, { expectedVersion: brief.value.version });
  if (!done) {
    message.value = commands.releaseBrief.message ?? null;
    return;
  }
  emit('changed');
}
</script>

<template>
  <section class="flex flex-col gap-3">
    <ImansSectionHeader
      :title="t('huvela.journeys.onboarding.brief.title')"
      :description="released ? t('huvela.journeys.onboarding.brief.released_on', { date: format.instant(brief!.releasedAt!) }) : onboarding.may.editBrief ? t('huvela.journeys.onboarding.brief.draft_help') : undefined"
    />
    <p
      v-if="!brief && !onboarding.may.editBrief"
      class="text-sm text-muted"
    >
      {{ onboarding.as === 'subject' ? t('huvela.journeys.onboarding.brief.not_ready') : t('huvela.journeys.onboarding.brief.none') }}
    </p>
    <dl
      v-else-if="rows.length > 0"
      class="grid grid-cols-1 gap-3 text-sm @3xl:grid-cols-2"
    >
      <div
        v-for="row in rows"
        :key="row.key"
        class="flex flex-col gap-1"
      >
        <dt class="text-muted">
          {{ row.label }}
        </dt>
        <dd class="whitespace-pre-line text-highlighted">
          <ULink
            v-if="row.link"
            :to="row.text!"
            target="_blank"
            rel="noopener"
          >
            {{ row.text }}
          </ULink>
          <template v-else>
            {{ row.text }}
          </template>
        </dd>
      </div>
    </dl>
    <p
      v-else-if="onboarding.may.editBrief"
      class="text-sm text-muted"
    >
      {{ t('huvela.journeys.onboarding.brief.empty') }}
    </p>
    <div
      v-if="onboarding.may.editBrief"
      class="flex flex-wrap gap-2"
    >
      <UButton
        :label="brief && rows.length > 0 ? t('huvela.journeys.onboarding.brief.edit') : t('huvela.journeys.onboarding.brief.fill')"
        icon="i-lucide-pencil"
        color="neutral"
        variant="outline"
        @click="editing = true"
      />
      <UButton
        v-if="brief && !released"
        :label="t('huvela.journeys.onboarding.brief.release')"
        icon="i-lucide-send"
        :loading="commands.releaseBrief.pending"
        @click="release"
      />
    </div>
    <ImansFormError :message="message" />
    <BriefForm
      v-model:open="editing"
      :onboarding="onboarding"
      @saved="emit('changed')"
    />
  </section>
</template>
