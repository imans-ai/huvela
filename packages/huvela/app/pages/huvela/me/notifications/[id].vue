<script setup lang="ts">
/**
 * For me › Notifications › one Notification: opening it marks it read (in the list and on the
 * Host's bell). It says what happened and, when it leads somewhere, offers the way there. A
 * withdrawn Notification says only that it is no longer available. Another person's is not found.
 * When it has an external channel, it says what the Contact Window decided for it: held until the
 * person's working hours, withheld, or sent at once because it is urgent.
 */
import { type NotificationView, useNotificationText, useOpenedNotification } from '../../../../kernel/notifications';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.me', to: '/huvela/me' },
    { labelKey: 'huvela.notifications.nav.mine', to: '/huvela/me/notifications' },
    { labelKey: 'huvela.notifications.detail.crumb' },
  ],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const text = useNotificationText();
const { relative } = useImansFormat();
const route = useRoute();
const notification = useOpenedNotification(() => String(route.params.id));
const format = useTimeFormat();

/** What the Contact Window decided, when it is worth saying (inside the window says nothing). */
function contactLine(item: NotificationView): string | null {
  if (!item.contact || item.contact.decision === 'open') return null;
  return t(`huvela.notifications.detail.contact.${item.contact.decision}`, { from: item.contact.from ? format.instant(item.contact.from) : '' });
}
</script>

<template>
  <ImansPage
    id="huvela-me-notification"
    width="narrow"
  >
    <HuvelaRegion
      :query="notification"
      :not-found="{ icon: 'i-lucide-bell-off', title: t('huvela.notifications.detail.not_found.title'), description: t('huvela.notifications.detail.not_found.description'), actionLabel: t('huvela.notifications.detail.back'), actionTo: '/huvela/me/notifications' }"
    >
      <template #default="{ data: item }">
        <UCard>
          <div class="flex flex-col gap-4">
            <div class="flex flex-col gap-1">
              <h2 class="font-heading text-lg font-medium text-highlighted">
                {{ text(item.titleKey, item.params) }}
              </h2>
              <p class="text-sm text-dimmed">
                {{ t(item.labelKey) }} · <time :datetime="item.occurredAt">{{ relative(item.occurredAt) }}</time>
              </p>
            </div>
            <p v-if="item.bodyKey">
              {{ text(item.bodyKey, item.params) }}
            </p>
            <p class="text-sm text-muted">
              {{ t('huvela.notifications.detail.not_work') }}
            </p>
            <p
              v-if="contactLine(item)"
              class="text-sm text-muted"
            >
              {{ contactLine(item) }}
            </p>
            <div class="flex flex-wrap gap-3">
              <UButton
                v-if="item.link"
                :label="t('huvela.notifications.detail.open')"
                :to="item.link"
                icon="i-lucide-arrow-right"
                color="primary"
              />
              <UButton
                :label="t('huvela.notifications.detail.back')"
                to="/huvela/me/notifications"
                icon="i-lucide-arrow-left"
                color="neutral"
                variant="outline"
              />
            </div>
          </div>
        </UCard>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
