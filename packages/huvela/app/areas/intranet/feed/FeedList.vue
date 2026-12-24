<script setup lang="ts">
/**
 * The feed in the decided order: the reader's pending Read Confirmation Requests first (three, then
 * "N more" to My confirmations), then active pins, then everything newest first, with "Show more"
 * for the next page. One column on every width: this is the phone design.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import PublicationCard from './PublicationCard.vue';
import { type FeedFilter, useFeed } from './queries';

const props = defineProps<{ filter: FeedFilter }>();
const { t } = useI18n();
const feed = useFeed(() => props.filter);
</script>

<template>
  <HuvelaRegion
    :query="feed.first"
    :empty="{ icon: 'i-lucide-newspaper', title: t('huvela.intranet.feed.empty.title'), description: t('huvela.intranet.feed.empty.description') }"
  >
    <template #default="{ data }">
      <div class="flex flex-col gap-6">
        <section
          v-if="data.confirmations.length > 0"
          class="flex flex-col gap-2"
          :aria-label="t('huvela.intranet.announcements.feed.title')"
        >
          <ImansSectionHeader :title="t('huvela.intranet.announcements.feed.title')" />
          <ul class="flex flex-col divide-y divide-default">
            <li
              v-for="card in data.confirmations"
              :key="card.id"
            >
              <PublicationCard :card="card" />
            </li>
          </ul>
          <UButton
            v-if="data.moreConfirmations > 0"
            class="self-start"
            color="neutral"
            variant="outline"
            icon="i-lucide-check-check"
            to="/huvela/me/confirmations"
            :label="t('huvela.intranet.announcements.feed.more', { count: data.moreConfirmations }, data.moreConfirmations)"
          />
        </section>
        <section
          v-if="data.pins.length > 0"
          class="flex flex-col gap-2"
          :aria-label="t('huvela.intranet.feed.pins')"
        >
          <ImansSectionHeader :title="t('huvela.intranet.feed.pins')" />
          <ul class="flex flex-col divide-y divide-default">
            <li
              v-for="card in data.pins"
              :key="card.id"
            >
              <PublicationCard :card="card" />
            </li>
          </ul>
        </section>
        <section
          class="flex flex-col gap-2"
          :aria-label="t('huvela.intranet.feed.latest')"
        >
          <ImansSectionHeader
            v-if="data.pins.length > 0"
            :title="t('huvela.intranet.feed.latest')"
          />
          <p
            v-if="feed.timeline.length === 0 && !data.highlights?.length && !data.boardRemovals?.length"
            class="text-sm text-muted"
          >
            {{ t('huvela.intranet.feed.nothing_else') }}
          </p>
          <ul class="flex flex-col divide-y divide-default">
            <li
              v-for="item in feed.timeline"
              :key="item.id"
            >
              <PublicationCard
                v-if="item.card"
                :card="item.card"
              />
              <div
                v-else-if="item.entry"
                class="flex min-h-16 flex-col justify-center gap-1 py-3"
              >
                <NuxtLink
                  v-if="item.entry.href"
                  :to="item.entry.href"
                  class="font-medium text-highlighted hover:underline"
                >{{ item.entry.title }}</NuxtLink>
                <p v-else>
                  {{ item.entry.title }}
                </p>
                <p
                  v-if="item.entry.summary"
                  class="text-sm text-muted"
                >
                  {{ item.entry.summary }}
                </p>
              </div>
            </li>
            <li
              v-for="highlight in data.highlights"
              :key="highlight.id"
              class="flex min-h-16 items-center py-3"
            >
              {{ t(highlight.labelKey) }} · {{ highlight.title }}
            </li>
            <li
              v-for="removal in data.boardRemovals"
              :key="removal.id"
              class="flex min-h-16 flex-col justify-center gap-1 py-3"
            >
              <p class="font-medium text-highlighted">
                {{ t('huvela.intranet.board_removal.removed') }}
              </p>
              <p class="text-sm text-muted">
                {{ t(`huvela.intranet.board_removal.reasons.${removal.reason}`) }}
              </p>
            </li>
          </ul>
          <UButton
            v-if="feed.hasMore"
            class="self-start"
            color="neutral"
            variant="outline"
            icon="i-lucide-chevrons-down"
            :loading="feed.loading"
            :label="t('huvela.intranet.feed.more')"
            @click="feed.loadMore()"
          />
        </section>
      </div>
    </template>
  </HuvelaRegion>
</template>
