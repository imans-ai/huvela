<script setup lang="ts">
/**
 * My recognitions (`/huvela/recognition/mine`): the publication questions waiting for my answer
 * first (the Inbox links here), then what I received and what I gave, newest first, each with where
 * it stands; and my preferences: whether what I receive goes on the wall, asks me first or stays
 * with me, and how my work anniversary is shown. Nothing is counted. One column on every width:
 * this is the phone design.
 */
import { computed, ref, watch } from 'vue';
import { ANNIVERSARY_DISPLAYS, PREFERENCES, RecognitionCard, type RecognitionCardView, useMine, useSetPreference } from '../../../areas/recognition';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.recognition.nav.wall', to: '/huvela/recognition' }, { labelKey: 'huvela.recognition.nav.mine' }],
  permission: 'huvela.recognition.use',
});

const { t } = useI18n();
const toast = useToast();
const route = useRoute();
const mine = useMine();
const setPreference = useSetPreference();

/** "Organization default" has a value of its own: a select item cannot carry an empty value. */
const DEFAULT = 'default';
const show = ref<string>(DEFAULT);
const anniversary = ref<(typeof ANNIVERSARY_DISPLAYS)[number]>('shown');
watch(() => mine.data?.preference, (preference) => {
  if (!preference) return;
  show.value = preference.show ?? DEFAULT;
  anniversary.value = preference.anniversary;
}, { immediate: true });

const showItems = computed(() => {
  const fallback = mine.data?.preference?.organizationDefault ?? 'publicly';
  return [
    { value: DEFAULT, label: t('huvela.recognition.preferences.default', { choice: t(`huvela.recognition.preferences.show.${fallback}`) }) },
    ...PREFERENCES.map(value => ({ value, label: t(`huvela.recognition.preferences.show.${value}`) })),
  ];
});
const anniversaryItems = computed(() => ANNIVERSARY_DISPLAYS.map(value => ({ value, label: t(`huvela.recognition.preferences.anniversary.${value}`) })));
const highlighted = computed(() => (typeof route.query.question === 'string' ? route.query.question : null));

async function savePreference() {
  const preference = mine.data?.preference;
  if (!preference) return;
  const saved = await setPreference.run({
    show: PREFERENCES.find(value => value === show.value) ?? null,
    anniversary: ANNIVERSARY_DISPLAYS.find(value => value === anniversary.value) ?? 'shown',
  }, { expectedVersion: preference.version });
  if (!saved) {
    toast.add({ title: setPreference.message ?? t('huvela.recognition.card.failed'), color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  toast.add({ title: t('huvela.recognition.preferences.saved'), color: 'success', icon: 'i-lucide-check' });
  await mine.refresh();
}

const sections = (data: { questions: readonly RecognitionCardView[]; received: readonly RecognitionCardView[]; given: readonly RecognitionCardView[] }) => [
  { key: 'questions', title: t('huvela.recognition.mine.questions'), items: data.questions },
  { key: 'received', title: t('huvela.recognition.mine.received'), items: data.received.filter(card => !data.questions.some(item => item.id === card.id)) },
  { key: 'given', title: t('huvela.recognition.mine.given'), items: data.given },
].filter(section => section.items.length > 0 || section.key !== 'questions');
</script>

<template>
  <ImansPage
    id="huvela-recognition-mine"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-heart"
        :title="t('huvela.recognition.nav.mine')"
        :description="t('huvela.recognition.mine.description')"
      />
    </template>
    <HuvelaRegion :query="mine">
      <template #default="{ data }">
        <HuvelaNothingForYou
          v-if="!data.viewerLinked"
          icon="i-lucide-user-x"
          :title="t('huvela.recognition.mine.unlinked.title')"
          :description="t('huvela.recognition.mine.unlinked.description')"
        />
        <div
          v-else
          class="flex flex-col gap-8"
        >
          <section
            v-for="section in sections(data)"
            :key="section.key"
            class="flex flex-col gap-2"
            :aria-label="section.title"
          >
            <ImansSectionHeader :title="section.title" />
            <p
              v-if="section.items.length === 0"
              class="text-sm text-muted"
            >
              {{ t(`huvela.recognition.mine.none_${section.key}`) }}
            </p>
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="card in section.items"
                :key="card.id"
                :class="card.id === highlighted ? 'rounded-md ring-2 ring-primary' : undefined"
              >
                <RecognitionCard
                  :card="card"
                  @changed="mine.refresh()"
                />
              </li>
            </ul>
          </section>
          <section
            v-if="data.preference"
            class="flex flex-col gap-4"
            :aria-label="t('huvela.recognition.preferences.title')"
          >
            <ImansSectionHeader
              :title="t('huvela.recognition.preferences.title')"
              :description="data.wallOn ? t('huvela.recognition.preferences.description') : t('huvela.recognition.preferences.wall_off')"
            />
            <UFormField
              name="show"
              :label="t('huvela.recognition.preferences.show_label')"
            >
              <URadioGroup
                v-model="show"
                :items="showItems"
              />
            </UFormField>
            <UFormField
              name="anniversary"
              :label="t('huvela.recognition.preferences.anniversary_label')"
              :description="t('huvela.recognition.preferences.anniversary_help')"
            >
              <URadioGroup
                v-model="anniversary"
                :items="anniversaryItems"
              />
            </UFormField>
            <UButton
              class="self-start"
              icon="i-lucide-save"
              :label="t('huvela.recognition.preferences.save')"
              :loading="setPreference.pending"
              @click="savePreference"
            />
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
