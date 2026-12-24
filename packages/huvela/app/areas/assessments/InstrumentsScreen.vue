<script setup lang="ts">
/**
 * Assessment Instruments (`/huvela/assessments/instruments`): each instrument with its gates as a
 * checklist (rights, translation per locale, classification per country of the Organization), the
 * use fixed to development, and the administrator's actions: record a translation review, make the
 * latest version available, suspend it. Below, the registered professionals. Instruments of the
 * Organization's own are created through the API (`POST /api/huvela/ui/assessments/instruments`);
 * their editor is a later screen.
 */
import { ref } from 'vue';
import { HuvelaRegion } from '../../kernel/screens';
import { useTimeFormat } from '../../kernel/time';
import ProfessionalForm from './ProfessionalForm.vue';
import ReviewForm from './ReviewForm.vue';
import { type InstrumentView, localized } from './model';
import { useAssessmentAction, useInstruments, useProfessionals } from './queries';

const { t, locale } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const list = useInstruments();
const professionals = useProfessionals();
const reviewFor = ref<InstrumentView | null>(null);
const reviewOpen = ref(false);
const professionalOpen = ref(false);
const actingId = ref('');
const makeAvailable = useAssessmentAction<Record<string, never>, unknown>('POST', () => `instruments/${actingId.value}/available`);
const suspend = useAssessmentAction<{ reason: string }, unknown>('POST', () => `instruments/${actingId.value}/suspend`);

function openReview(item: InstrumentView): void {
  reviewFor.value = item;
  reviewOpen.value = true;
}

async function onMakeAvailable(item: InstrumentView): Promise<void> {
  actingId.value = item.id;
  const done = await makeAvailable.run({}, { expectedVersion: item.version });
  if (done) await list.refresh();
  else toast.add({ title: makeAvailable.message ?? '', color: 'error' });
}

async function onSuspend(item: InstrumentView): Promise<void> {
  const ok = await confirm({
    title: t('huvela.assessments.instruments.suspend_title', { name: localized(item.latest.name, locale.value) }),
    description: t('huvela.assessments.instruments.suspend_description'),
    confirmLabel: t('huvela.assessments.instruments.suspend'),
    destructive: true,
  });
  if (!ok) return;
  actingId.value = item.id;
  const done = await suspend.run({ reason: t('huvela.assessments.instruments.suspend_reason') }, { expectedVersion: item.version });
  if (done) await list.refresh();
  else toast.add({ title: suspend.message ?? '', color: 'error' });
}

const canMakeAvailable = (item: InstrumentView) => item.state !== 'retired' && !(item.state === 'available' && item.availableNumber === item.latest.number);
const translated = (item: InstrumentView) => item.latest.locales.filter(entry => entry.status === 'translated').length > 0;
</script>

<template>
  <div class="flex flex-col gap-8">
    <HuvelaRegion
      :query="list"
      :empty="{ icon: 'i-lucide-compass', title: t('huvela.assessments.instruments.empty_title'), description: t('huvela.assessments.instruments.empty_description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col gap-4">
          <li
            v-for="item in data"
            :key="item.id"
            class="flex flex-col gap-4 rounded-md border border-default p-4"
          >
            <ImansSectionHeader
              :title="localized(item.latest.name, locale)"
              :description="t('huvela.assessments.instruments.line', { origin: t(`huvela.assessments.origins.${item.origin}`), number: item.latest.number, items: item.latest.items })"
              :level="2"
            >
              <template #actions>
                <UBadge
                  :label="t(`huvela.assessments.instrument_states.${item.state}`)"
                  :color="item.state === 'available' ? 'info' : 'neutral'"
                  variant="subtle"
                />
              </template>
            </ImansSectionHeader>
            <p class="text-sm">
              {{ localized(item.latest.purpose, locale) }}
            </p>
            <p class="text-xs text-muted">
              {{ t('huvela.assessments.instruments.uses', { uses: item.latest.allowedUses.map(use => t(`huvela.assessments.uses.${use}`)).join(', ') }) }}
            </p>
            <ul
              class="flex flex-col gap-2 text-sm"
              :aria-label="t('huvela.assessments.instruments.gates')"
            >
              <li class="flex items-start gap-2">
                <UIcon
                  :name="item.gates.rights === 'recorded' ? 'i-lucide-circle-check' : 'i-lucide-circle-alert'"
                  class="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{{ t(`huvela.assessments.gates.rights_${item.gates.rights}`) }}</span>
              </li>
              <li class="flex items-start gap-2">
                <UIcon
                  :name="item.gates.offeredLocales.length > 0 ? 'i-lucide-circle-check' : 'i-lucide-circle-alert'"
                  class="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span v-if="item.gates.offeredLocales.length > 0">
                  {{ t('huvela.assessments.gates.offered_in', { locales: item.gates.offeredLocales.map(code => t(`huvela.assessments.locales.${code}`)).join(', ') }) }}
                </span>
                <span v-else>{{ t('huvela.assessments.gates.offered_nowhere') }}</span>
              </li>
              <li
                v-for="review in item.gates.reviews"
                :key="review.locale"
                class="ml-6 text-muted"
              >
                {{ t(review.demo ? 'huvela.assessments.gates.review_demo' : 'huvela.assessments.gates.review', { locale: t(`huvela.assessments.locales.${review.locale}`), date: format.date(review.reviewedOn) }) }}
              </li>
              <li
                v-for="classification in item.gates.classifications"
                :key="classification.country"
                class="flex items-start gap-2"
              >
                <UIcon
                  :name="classification.status === 'unclassified' ? 'i-lucide-circle-alert' : 'i-lucide-circle-check'"
                  class="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  {{ t('huvela.assessments.gates.classification', { country: classification.country, status: t(`huvela.assessments.classifications.${classification.status}`) }) }}
                  <span
                    v-if="classification.demo"
                    class="text-muted"
                  >{{ t('huvela.assessments.gates.demo') }}</span>
                </span>
              </li>
            </ul>
            <div class="flex flex-wrap gap-2">
              <UButton
                v-if="translated(item)"
                :label="t('huvela.assessments.instruments.record_review')"
                icon="i-lucide-languages"
                color="neutral"
                variant="outline"
                @click="openReview(item)"
              />
              <UButton
                v-if="canMakeAvailable(item)"
                :label="t('huvela.assessments.instruments.make_available')"
                icon="i-lucide-circle-play"
                color="primary"
                :loading="makeAvailable.pending && actingId === item.id"
                @click="onMakeAvailable(item)"
              />
              <UButton
                v-if="item.state === 'available'"
                :label="t('huvela.assessments.instruments.suspend')"
                icon="i-lucide-circle-pause"
                color="neutral"
                variant="outline"
                @click="onSuspend(item)"
              />
            </div>
          </li>
        </ul>
      </template>
    </HuvelaRegion>

    <section class="flex flex-col gap-3">
      <ImansSectionHeader
        :title="t('huvela.assessments.professionals.heading')"
        :description="t('huvela.assessments.professionals.help')"
        :level="2"
      >
        <template #actions>
          <UButton
            :label="t('huvela.assessments.professionals.add')"
            icon="i-lucide-plus"
            color="neutral"
            variant="outline"
            @click="professionalOpen = true"
          />
        </template>
      </ImansSectionHeader>
      <HuvelaRegion
        :query="professionals"
        :empty="{ icon: 'i-lucide-badge-check', title: t('huvela.assessments.professionals.empty_title'), description: t('huvela.assessments.professionals.empty_description') }"
      >
        <template #default="{ data }">
          <ul class="flex flex-col divide-y divide-default">
            <li
              v-for="item in data"
              :key="item.id"
              class="flex flex-col gap-1 py-2"
            >
              <span class="font-medium">{{ item.name }}</span>
              <span class="text-sm text-muted">{{ t('huvela.assessments.professionals.line', { council: item.council, region: item.region, number: item.number, date: format.date(item.verifiedOn) }) }}</span>
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </section>

    <ReviewForm
      v-if="reviewFor"
      v-model:open="reviewOpen"
      :instrument="reviewFor"
      @saved="list.refresh()"
    />
    <ProfessionalForm
      v-model:open="professionalOpen"
      @saved="professionals.refresh()"
    />
  </div>
</template>
