<script setup lang="ts">
/**
 * Self-knowledge (`/huvela/me/assessments`): offers waiting for an answer, Applications under way,
 * the Person's results, and the catalogue of what they may take, with the reason in words when they
 * cannot. Large rows, one column under `@3xl`, no table.
 */
import { computed, ref } from 'vue';
import { HuvelaRegion } from '../../kernel/screens';
import { useTimeFormat } from '../../kernel/time';
import NoticeSlideover from './NoticeSlideover.vue';
import { type CatalogueEntry, type MyApplication, localized } from './model';
import { useAssessmentAction, useAssessmentCatalogue, useMyApplications } from './queries';

const { t, locale } = useI18n();
const format = useTimeFormat();
const toast = useToast();
const confirm = useImansConfirm();
const router = useRouter();
const catalogue = useAssessmentCatalogue();
const applications = useMyApplications();

const offers = computed(() => (applications.data ?? []).filter(item => item.state === 'offered'));
const underWay = computed(() => (applications.data ?? []).filter(item => item.state === 'accepted' || item.state === 'in_progress'));
const results = computed(() => (applications.data ?? []).filter(item => item.result !== null && item.result.state !== 'deleted'));

const noticeOpen = ref(false);
const noticeFor = ref<{ instrumentId: string; locales: readonly string[]; offer: { applicationId: string; version: number } | null } | null>(null);
const decliningId = ref('');
const declineCommand = useAssessmentAction<Record<string, never>, { state: string }>('POST', () => `applications/${decliningId.value}/decline`);

function localesOf(instrumentId: string): readonly string[] {
  return catalogue.data?.find(entry => entry.instrumentId === instrumentId)?.locales ?? [];
}

function openStart(entry: CatalogueEntry): void {
  noticeFor.value = { instrumentId: entry.instrumentId, locales: entry.locales, offer: null };
  noticeOpen.value = true;
}

function openAccept(item: MyApplication): void {
  noticeFor.value = { instrumentId: item.instrumentId, locales: localesOf(item.instrumentId), offer: { applicationId: item.id, version: item.version } };
  noticeOpen.value = true;
}

async function onDecline(item: MyApplication): Promise<void> {
  const ok = await confirm({
    title: t('huvela.assessments.mine.decline_title', { name: localized(item.name, locale.value) }),
    description: t('huvela.assessments.mine.decline_description'),
    confirmLabel: t('huvela.assessments.mine.decline'),
  });
  if (!ok) return;
  decliningId.value = item.id;
  const done = await declineCommand.run({}, { expectedVersion: item.version });
  if (done) await applications.refresh();
  else toast.add({ title: declineCommand.message ?? '', color: 'error' });
}

async function onStarted(applicationId: string): Promise<void> {
  await router.push(`/huvela/me/assessments/${applicationId}`);
}

const refusalText = (entry: CatalogueEntry) => (entry.refusal === 'retake_too_soon' && entry.retakeOpensOn
  ? t('huvela.assessments.refusals.retake_too_soon', { date: format.date(entry.retakeOpensOn) })
  : t(`huvela.assessments.refusals.${entry.refusal}`));
</script>

<template>
  <div class="flex flex-col gap-8">
    <div class="flex flex-wrap justify-end gap-2">
      <UButton
        :label="t('huvela.assessments.nav.shared')"
        icon="i-lucide-users"
        color="neutral"
        variant="outline"
        to="/huvela/me/assessments/shared"
      />
    </div>

    <HuvelaRegion :query="applications">
      <template #default>
        <div class="flex flex-col gap-8">
          <section
            v-if="offers.length > 0"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader
              :title="t('huvela.assessments.mine.offers')"
              :description="t('huvela.assessments.mine.offers_help')"
              :level="2"
            />
            <ul class="flex flex-col gap-2">
              <li
                v-for="item in offers"
                :key="item.id"
                class="flex min-h-16 flex-col gap-3 rounded-md border border-default p-4 @3xl:flex-row @3xl:items-center @3xl:justify-between"
              >
                <div class="flex flex-col gap-1">
                  <span class="font-medium">{{ localized(item.name, locale) }}</span>
                  <span
                    v-if="item.expiresOn"
                    class="text-sm text-muted"
                  >{{ t('huvela.assessments.mine.open_until', { date: format.date(item.expiresOn) }) }}</span>
                </div>
                <div class="flex flex-wrap gap-2">
                  <UButton
                    :label="t('huvela.assessments.mine.accept')"
                    color="primary"
                    @click="openAccept(item)"
                  />
                  <UButton
                    :label="t('huvela.assessments.mine.decline')"
                    color="neutral"
                    variant="outline"
                    @click="onDecline(item)"
                  />
                </div>
              </li>
            </ul>
          </section>

          <section
            v-if="underWay.length > 0"
            class="flex flex-col gap-3"
          >
            <ImansSectionHeader
              :title="t('huvela.assessments.mine.under_way')"
              :level="2"
            />
            <ul class="flex flex-col gap-2">
              <li
                v-for="item in underWay"
                :key="item.id"
              >
                <NuxtLink
                  :to="`/huvela/me/assessments/${item.id}`"
                  class="flex min-h-16 items-center justify-between gap-3 rounded-md border border-default p-4 hover:bg-elevated"
                >
                  <span class="font-medium">{{ localized(item.name, locale) }}</span>
                  <span class="text-sm text-muted">{{ t('huvela.assessments.mine.continue') }}</span>
                </NuxtLink>
              </li>
            </ul>
          </section>

          <section class="flex flex-col gap-3">
            <ImansSectionHeader
              :title="t('huvela.assessments.mine.results')"
              :description="t('huvela.assessments.mine.results_help')"
              :level="2"
            />
            <p
              v-if="results.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.assessments.mine.no_results') }}
            </p>
            <ul
              v-else
              class="flex flex-col gap-2"
            >
              <li
                v-for="item in results"
                :key="item.id"
              >
                <NuxtLink
                  :to="`/huvela/me/assessments/${item.id}`"
                  class="flex min-h-16 flex-col gap-1 rounded-md border border-default p-4 hover:bg-elevated @3xl:flex-row @3xl:items-center @3xl:justify-between"
                >
                  <span class="font-medium">{{ localized(item.name, locale) }}</span>
                  <span class="flex items-center gap-2 text-sm text-muted">
                    <span v-if="item.completedAt">{{ format.instant(item.completedAt, { dateStyle: 'medium' }) }}</span>
                    <UBadge
                      v-if="item.result?.state === 'awaiting_feedback'"
                      :label="t('huvela.assessments.result_states.awaiting_feedback')"
                      color="neutral"
                      variant="subtle"
                    />
                    <UBadge
                      v-if="item.result?.old"
                      :label="t('huvela.assessments.result.old')"
                      color="neutral"
                      variant="subtle"
                    />
                  </span>
                </NuxtLink>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </HuvelaRegion>

    <section class="flex flex-col gap-3">
      <ImansSectionHeader
        :title="t('huvela.assessments.mine.catalogue')"
        :description="t('huvela.assessments.mine.catalogue_help')"
        :level="2"
      />
      <HuvelaRegion
        :query="catalogue"
        :empty="{ icon: 'i-lucide-compass', title: t('huvela.assessments.mine.empty_title'), description: t('huvela.assessments.mine.empty_description') }"
      >
        <template #default="{ data }">
          <ul class="flex flex-col gap-3">
            <li
              v-for="entry in data"
              :key="entry.instrumentId"
              class="flex flex-col gap-3 rounded-md border border-default p-4"
            >
              <div class="flex flex-col gap-1">
                <span class="font-medium">{{ localized(entry.name, locale) }}</span>
                <span class="text-sm">{{ localized(entry.purpose, locale) }}</span>
                <span class="text-sm text-muted">{{ t('huvela.assessments.mine.minutes', { count: entry.minutes }, entry.minutes) }}</span>
                <span class="text-xs text-muted">{{ localized(entry.credit, locale) }}</span>
              </div>
              <p
                v-if="entry.refusal"
                class="text-sm text-muted"
              >
                {{ refusalText(entry) }}
              </p>
              <div v-else>
                <UButton
                  :label="t('huvela.assessments.mine.start')"
                  icon="i-lucide-play"
                  color="primary"
                  @click="openStart(entry)"
                />
              </div>
            </li>
          </ul>
        </template>
      </HuvelaRegion>
    </section>

    <NoticeSlideover
      v-if="noticeFor"
      v-model:open="noticeOpen"
      :instrument-id="noticeFor.instrumentId"
      :locales="noticeFor.locales"
      :offer="noticeFor.offer"
      @started="onStarted"
    />
  </div>
</template>
