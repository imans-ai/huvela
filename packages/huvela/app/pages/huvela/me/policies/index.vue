<script setup lang="ts">
/**
 * For me › Policies and agreements: what waits for the viewer's Acceptance and what they accepted,
 * with when and at which level. Choosing a text opens the reading mode in the page (`?read=<id>`,
 * so Back returns to the list): the text at full width with a sticky bar whose button names the
 * level, and the receipt under it once accepted. With several texts waiting, "Read them together"
 * opens them as stacked cards with one confirmation for all (`?read=all`). Phone-first: large
 * rows, no table, the reading mode fills the screen. A viewer not linked to a Person sees why
 * nothing is here.
 */
import { computed } from 'vue';
import {
  AcceptanceBundleReader, AcceptanceReader, type AcceptanceRequestView, acceptanceStateColor, ceremonyCandidates, readingTarget, requestById, typeLabel,
  useMyAcceptances,
} from '../../../../kernel/documents';
import { HuvelaNothingForYou, HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.acceptance.nav.mine' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const format = useImansFormat();
const toast = useToast();
const route = useRoute();
const router = useRouter();
const mine = useMyAcceptances();
const label = (key: string) => t(key);
const target = computed(() => readingTarget(route.query.read));
const together = computed(() => ceremonyCandidates(mine.data?.pending ?? []));
/** The one request the reading mode shows, when `?read=` names one of the viewer's. */
const reading = computed(() => {
  const chosen = target.value;
  return chosen?.kind === 'one' && mine.data ? requestById(mine.data, chosen.requestId) : null;
});

const nameOf = (request: AcceptanceRequestView) => request.title || typeLabel(request.type, label);

function read(requestId: string) {
  void router.push({ query: { ...route.query, read: requestId } });
}

function backToList() {
  const query = { ...route.query };
  delete query.read;
  void router.push({ query });
}

async function onBundleAccepted(count: number) {
  toast.add({ title: t('huvela.acceptance.bundle.done', count), color: 'success', icon: 'i-lucide-badge-check' });
  await mine.refresh();
  backToList();
}
</script>

<template>
  <ImansPage
    id="huvela-me-policies"
    :width="target ? 'wide' : 'medium'"
  >
    <HuvelaRegion
      :query="mine"
      :empty="{ icon: 'i-lucide-signature', title: t('huvela.acceptance.mine.empty.title'), description: t('huvela.acceptance.mine.empty.description') }"
    >
      <template #default="{ data }">
        <HuvelaNothingForYou
          v-if="!data.linked"
          icon="i-lucide-signature"
          :title="t('huvela.acceptance.mine.unlinked.title')"
          :description="t('huvela.acceptance.mine.unlinked.description')"
        />
        <div
          v-else-if="target"
          class="flex flex-col gap-4"
        >
          <UButton
            :label="t('huvela.acceptance.reader.back')"
            icon="i-lucide-arrow-left"
            color="neutral"
            variant="ghost"
            class="self-start"
            @click="backToList()"
          />
          <template v-if="target.kind === 'all'">
            <AcceptanceBundleReader
              v-if="together.length > 0"
              :requests="together"
              @accepted="(result) => onBundleAccepted(result.requests.length)"
            />
            <p
              v-else
              class="text-sm text-muted"
            >
              {{ t('huvela.acceptance.mine.nothing_pending') }}
            </p>
          </template>
          <template v-else>
            <AcceptanceReader
              v-if="reading"
              :key="reading.id"
              :request="reading"
              @accepted="mine.refresh()"
            />
            <p
              v-else
              class="text-sm text-muted"
            >
              {{ t('huvela.acceptance.reader.gone') }}
            </p>
          </template>
        </div>
        <div
          v-else
          class="flex flex-col gap-6"
        >
          <section class="flex flex-col gap-3">
            <ImansSectionHeader :title="t('huvela.acceptance.mine.pending')" />
            <p
              v-if="data.pending.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.acceptance.mine.nothing_pending') }}
            </p>
            <div
              v-if="together.length > 1"
              class="flex min-h-16 flex-col gap-3 rounded-md border border-default bg-elevated p-4 @3xl:flex-row @3xl:items-center"
            >
              <p class="min-w-0 flex-1 text-sm">
                {{ t('huvela.acceptance.bundle.offer', together.length) }}
              </p>
              <UButton
                :label="t('huvela.acceptance.bundle.open')"
                icon="i-lucide-layers"
                color="neutral"
                variant="outline"
                class="min-h-16 justify-center @3xl:min-h-0"
                @click="read('all')"
              />
            </div>
            <ul
              v-if="data.pending.length > 0"
              role="list"
              class="grid grid-cols-1 gap-3"
            >
              <li
                v-for="request in data.pending"
                :key="request.id"
                class="flex min-h-16 flex-col gap-3 rounded-md border border-default bg-default p-4 @3xl:flex-row @3xl:items-center"
              >
                <span class="min-w-0 flex-1">
                  <span class="block font-heading text-base font-medium text-highlighted">
                    {{ nameOf(request) }}
                  </span>
                  <span class="mt-1 block text-sm text-muted">
                    {{ t(`huvela.acceptance.levels.${request.level}`) }} · {{ t('huvela.acceptance.mine.asked_on', { date: format.date(request.createdAt) }) }}
                  </span>
                </span>
                <UButton
                  :label="t(`huvela.acceptance.mine.open.${request.level}`)"
                  :aria-label="t('huvela.acceptance.mine.open_named', { name: nameOf(request) })"
                  icon="i-lucide-file-text"
                  color="primary"
                  class="min-h-16 justify-center @3xl:min-h-0"
                  @click="read(request.id)"
                />
              </li>
            </ul>
          </section>
          <section class="flex flex-col gap-3">
            <ImansSectionHeader :title="t('huvela.acceptance.mine.accepted')" />
            <p
              v-if="data.accepted.length === 0"
              class="text-sm text-muted"
            >
              {{ t('huvela.acceptance.mine.nothing_accepted') }}
            </p>
            <ul
              v-else
              role="list"
              class="grid grid-cols-1 gap-3"
            >
              <li
                v-for="request in data.accepted"
                :key="request.id"
                class="flex min-h-16 flex-col gap-3 rounded-md border border-default bg-default p-4 @3xl:flex-row @3xl:items-center"
              >
                <span class="min-w-0 flex-1">
                  <span class="block font-heading text-base font-medium text-highlighted">
                    {{ nameOf(request) }}
                  </span>
                  <span
                    v-if="request.acceptance"
                    class="mt-1 block text-sm text-muted"
                  >
                    {{ t('huvela.acceptance.mine.accepted_on', { date: format.date(request.acceptance.acceptedAt, 'dateTime') }) }}
                  </span>
                </span>
                <UBadge
                  :label="t(`huvela.acceptance.levels.${request.level}`)"
                  :color="acceptanceStateColor(request.state)"
                  variant="subtle"
                  class="self-start @3xl:self-center"
                />
                <UButton
                  :label="t('huvela.acceptance.mine.receipt')"
                  :aria-label="t('huvela.acceptance.mine.receipt_named', { name: nameOf(request) })"
                  icon="i-lucide-receipt-text"
                  color="neutral"
                  variant="outline"
                  class="min-h-16 justify-center @3xl:min-h-0"
                  @click="read(request.id)"
                />
              </li>
            </ul>
          </section>
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
