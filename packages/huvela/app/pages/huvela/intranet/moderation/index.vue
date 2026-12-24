<script setup lang="ts">
/**
 * The moderation queue (`/huvela/intranet/moderation`): the cases that wait for a decision (urgent
 * ones first: a person's own image or someone's private matter, hidden at once; then appeals; then
 * the rest, oldest first) and, on the other tab, the decided ones; under them the Publishing
 * Restrictions, with the second moderator's "Confirm" for an every-Space one and "End" for any.
 * Every row is a large tap target that opens the case. The queue names no reporter: who reported is
 * in the case, for the moderators deciding it. One column on a phone.
 */
import { computed, ref } from 'vue';
import {
  type QueueFilter, type QueueItem, type RestrictionView, bylineName, spaceName, useEndRestriction, useModerationQueue, useRestrictionCommands,
} from '../../../../areas/intranet';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'talent',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.moderation' }],
  permission: 'huvela.intranet.moderate',
});

const { t } = useI18n();
const toast = useToast();
const route = useRoute();
const format = useTimeFormat();
const view = computed<string>({
  get: () => (route.query.view === 'decided' ? 'decided' : 'pending'),
  set: value => void navigateTo({ query: { ...route.query, view: value === 'pending' ? undefined : value } }, { replace: true }),
});
const tabs = computed(() => [
  { value: 'pending', label: t('huvela.intranet.moderation.queue.pending') },
  { value: 'decided', label: t('huvela.intranet.moderation.queue.decided') },
]);
const filter = computed<QueueFilter>(() => (view.value === 'decided' ? 'decided' : 'pending'));
const queue = useModerationQueue(filter);
const restrictions = useRestrictionCommands();
const ending = ref<string>('');
const endRestriction = useEndRestriction(ending);

const reasonsOf = (item: QueueItem) => item.reasons.map(reason => t(`huvela.intranet.moderation.reasons.${reason}`)).join(', ');
const stateLabel = (item: QueueItem) => (item.outcome && item.state !== 'open'
  ? t(`huvela.intranet.moderation.outcomes.${item.outcome}`)
  : t(`huvela.intranet.moderation.states.${item.state}`));

async function confirm(item: RestrictionView) {
  const done = await restrictions.restrict.run({ confirm: item.id }, { expectedVersion: item.version });
  toast.add(done ? { title: t('huvela.intranet.moderation.restriction.confirmed'), color: 'success' } : { title: restrictions.restrict.message ?? '', color: 'error' });
  await queue.refresh();
}

async function end(item: RestrictionView) {
  ending.value = item.id;
  const done = await endRestriction.run({}, { expectedVersion: item.version });
  toast.add(done ? { title: t('huvela.intranet.moderation.restriction.ended'), color: 'success' } : { title: endRestriction.message ?? '', color: 'error' });
  await queue.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-intranet-moderation"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-shield-alert"
        :title="t('huvela.intranet.nav.moderation')"
        :description="t('huvela.intranet.moderation.queue.description')"
      />
    </template>
    <div class="flex flex-col gap-6">
      <UTabs
        v-model="view"
        :items="tabs"
        :content="false"
        variant="link"
        class="w-full"
      />
      <HuvelaRegion
        :query="queue"
        :empty="{ icon: 'i-lucide-shield-check', title: t('huvela.intranet.moderation.queue.empty_title'), description: t('huvela.intranet.moderation.queue.empty_description') }"
      >
        <template #default="{ data }">
          <div class="flex flex-col gap-6">
            <section
              class="flex flex-col gap-2"
              :aria-label="t('huvela.intranet.moderation.queue.cases')"
            >
              <ImansSectionHeader :title="t('huvela.intranet.moderation.queue.cases')" />
              <p
                v-if="data.items.length === 0"
                class="text-sm text-muted"
              >
                {{ t('huvela.intranet.moderation.queue.no_cases') }}
              </p>
              <ul class="flex flex-col divide-y divide-default">
                <li
                  v-for="item in data.items"
                  :key="item.id"
                >
                  <NuxtLink
                    :to="`/huvela/intranet/moderation/${item.id}`"
                    class="flex min-h-16 flex-col gap-1 rounded-md px-2 py-3 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <span class="flex flex-wrap items-center gap-2">
                      <UBadge
                        v-if="item.urgent"
                        icon="i-lucide-siren"
                        color="error"
                        variant="subtle"
                        :label="t('huvela.intranet.moderation.queue.urgent')"
                      />
                      <UBadge
                        v-if="item.heldBy"
                        icon="i-lucide-eye-off"
                        color="warning"
                        variant="subtle"
                        :label="t(`huvela.intranet.moderation.held_by.${item.heldBy}`)"
                      />
                      <UBadge
                        color="neutral"
                        variant="outline"
                        :label="stateLabel(item)"
                      />
                      <span class="font-medium text-highlighted">{{ t(`huvela.intranet.moderation.targets.${item.target.kind === 'publication' ? item.target.publicationKind : item.target.kind}`) }}</span>
                    </span>
                    <span class="text-sm">{{ item.excerpt || '—' }}</span>
                    <span class="text-sm text-muted">
                      {{ bylineName(item.author, t) ?? '—' }} · {{ spaceName(item.space, t) }} · {{ t('huvela.intranet.moderation.queue.reports', { count: item.reports }, item.reports) }}<template v-if="item.reasons.length > 0">
                        · {{ reasonsOf(item) }}
                      </template>
                      · {{ format.instant(item.openedAt, { dateStyle: 'medium' }) }}
                    </span>
                  </NuxtLink>
                </li>
              </ul>
            </section>
            <section
              class="flex flex-col gap-2"
              :aria-label="t('huvela.intranet.moderation.restriction.list')"
            >
              <ImansSectionHeader :title="t('huvela.intranet.moderation.restriction.list')" />
              <p
                v-if="data.restrictions.length === 0"
                class="text-sm text-muted"
              >
                {{ t('huvela.intranet.moderation.restriction.none') }}
              </p>
              <ul class="flex flex-col divide-y divide-default">
                <li
                  v-for="item in data.restrictions"
                  :key="item.id"
                  class="flex min-h-16 flex-col gap-2 px-2 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
                >
                  <span class="flex flex-col gap-1">
                    <span class="font-medium text-highlighted">{{ bylineName(item.person, t) }}</span>
                    <span class="text-sm text-muted">
                      {{ item.space ? item.space.name : t('huvela.intranet.moderation.restriction.all_spaces') }} ·
                      {{ t(`huvela.intranet.moderation.restriction_reasons.${item.reason}`) }} ·
                      {{ t(`huvela.intranet.moderation.restriction.states.${item.state === 'active' && !item.inForce ? 'ended' : item.state}`) }} ·
                      {{ t('huvela.intranet.moderation.restriction.until', { date: format.instant(item.endsAt, { dateStyle: 'medium' }) }) }}
                    </span>
                  </span>
                  <span class="flex flex-wrap gap-2">
                    <UButton
                      v-if="item.canConfirm"
                      icon="i-lucide-check"
                      :label="t('huvela.intranet.moderation.restriction.confirm')"
                      :loading="restrictions.restrict.pending"
                      @click="confirm(item)"
                    />
                    <UButton
                      v-if="item.state !== 'ended' && (item.state === 'proposed' || item.inForce)"
                      color="neutral"
                      variant="outline"
                      icon="i-lucide-circle-stop"
                      :label="t('huvela.intranet.moderation.restriction.end')"
                      :loading="endRestriction.pending && ending === item.id"
                      @click="end(item)"
                    />
                  </span>
                </li>
              </ul>
            </section>
          </div>
        </template>
      </HuvelaRegion>
    </div>
  </ImansPage>
</template>
