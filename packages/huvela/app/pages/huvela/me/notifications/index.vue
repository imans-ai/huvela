<script setup lang="ts">
/**
 * For me › Notifications: what happened, newest first, with what is unread. Phone-first: large
 * rows, no table. Opening a row marks it read and shows where it leads; reading completes no work
 * (pending work is in the Inbox). A Notification the viewer may no longer see reads as withdrawn
 * and says nothing about its subject. A batched row (comments on one post) says how many events it
 * stands for.
 */
import { useMarkAllRead, useMyNotifications, useNotificationText } from '../../../../kernel/notifications';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me', to: '/huvela/me' }, { labelKey: 'huvela.notifications.nav.mine' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const text = useNotificationText();
const { relative } = useImansFormat();
const toast = useToast();
const unreadOnly = ref(false);
const notifications = useMyNotifications(unreadOnly);
const markAll = useMarkAllRead();
const unread = computed(() => notifications.data?.unread ?? 0);

async function markAllRead() {
  const done = await markAll.run({ ids: null });
  if (!done) {
    toast.add({ title: markAll.message, color: 'error', icon: 'i-lucide-circle-alert' });
    return;
  }
  await notifications.refresh();
}

const empty = computed(() => (unreadOnly.value
  ? { icon: 'i-lucide-check-check', title: t('huvela.notifications.list.no_unread.title'), description: t('huvela.notifications.list.no_unread.description') }
  : { icon: 'i-lucide-bell', title: t('huvela.notifications.list.empty.title'), description: t('huvela.notifications.list.empty.description') }));
</script>

<template>
  <ImansPage
    id="huvela-me-notifications"
    width="medium"
  >
    <template #toolbar>
      <ImansToolbar>
        <template #leading>
          <USwitch
            v-model="unreadOnly"
            :label="t('huvela.notifications.list.unread_only')"
          />
        </template>
        <template #actions>
          <UButton
            :label="t('huvela.notifications.list.preferences')"
            icon="i-lucide-sliders-horizontal"
            color="neutral"
            variant="outline"
            to="/huvela/me/notifications/preferences"
          />
          <UButton
            v-if="unread > 0"
            :label="t('huvela.notifications.list.mark_all_read')"
            icon="i-lucide-check-check"
            color="neutral"
            variant="outline"
            :loading="markAll.pending"
            @click="markAllRead"
          />
        </template>
      </ImansToolbar>
    </template>
    <p class="text-muted">
      {{ t('huvela.notifications.list.intro') }}
    </p>
    <HuvelaRegion
      :query="notifications"
      :empty="empty"
    >
      <template #default="{ data: list }">
        <p
          class="sr-only"
          aria-live="polite"
        >
          {{ t('huvela.notifications.list.unread_count', { count: list.unread }) }}
        </p>
        <ul
          role="list"
          class="grid grid-cols-1 gap-3"
        >
          <li
            v-for="item in list.items"
            :key="item.id"
          >
            <NuxtLink
              :to="`/huvela/me/notifications/${item.id}`"
              class="group flex min-h-16 items-start gap-4 rounded-md border border-default bg-default p-4 hover:border-accented hover:bg-elevated/50 focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none motion-safe:transition-colors"
            >
              <span
                class="mt-2 size-2 shrink-0 rounded-full"
                :class="item.read ? 'bg-transparent' : 'bg-primary'"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span
                  class="block text-base text-highlighted"
                  :class="item.read ? undefined : 'font-medium'"
                >
                  {{ text(item.titleKey, item.params) }}
                  <span
                    v-if="!item.read"
                    class="sr-only"
                  >{{ t('huvela.notifications.list.unread') }}</span>
                </span>
                <span
                  v-if="item.bodyKey"
                  class="mt-1 block text-sm text-muted"
                >
                  {{ text(item.bodyKey, item.params) }}
                </span>
                <span class="mt-1 flex flex-wrap items-center gap-2 text-xs text-dimmed">
                  <time :datetime="item.occurredAt">{{ relative(item.occurredAt) }}</time>
                  <UBadge
                    v-if="item.mandatory && !item.withdrawn"
                    :label="t('huvela.notifications.list.mandatory')"
                    color="neutral"
                    variant="subtle"
                  />
                  <UBadge
                    v-if="item.count > 1 && !item.withdrawn"
                    :label="t('huvela.notifications.list.count', { count: item.count })"
                    color="neutral"
                    variant="outline"
                  />
                </span>
              </span>
              <UIcon
                name="i-lucide-chevron-right"
                class="mt-1 size-5 shrink-0 text-dimmed"
                aria-hidden="true"
              />
            </NuxtLink>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
