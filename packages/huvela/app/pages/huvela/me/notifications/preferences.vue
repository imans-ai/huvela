<script setup lang="ts">
/**
 * For me › Notifications › Preferences: the kinds of notification by Notification Category, one
 * collapsible card each (closed by default; a category of one type is a single row). A row says
 * when the type is sent, which channels reach the person now (the compact summary), whether it is
 * the Organization's default or their own choice, a switch, and "Edit delivery", which opens the
 * delivery panel. Mandatory types have no switch: their channels are Required, locked with the
 * reason. Reset (a category, or one type in its panel) brings back the Organization's default. A
 * channel this installation cannot deliver is announced above the cards and disabled in the panel.
 * Phone: one column, rows of at least `min-h-16`, no table.
 */
import { computed, ref } from 'vue';
import {
  type Channel, type PreferenceView, DeliveryPanel, NotificationCategoryCard, NotificationTypeRow, categoryIcon, deliverySummary, groupByCategory, mutedFor,
  mutedWhenEnabled, unavailableChannels, useNotificationPreferences, useResetPreference, useSetPreference,
} from '../../../../kernel/notifications';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.me', to: '/huvela/me' },
    { labelKey: 'huvela.notifications.nav.mine', to: '/huvela/me/notifications' },
    { labelKey: 'huvela.notifications.preferences.crumb' },
  ],
  permission: 'huvela.self.use',
});

const { t, te } = useI18n();
const toast = useToast();
const preferences = useNotificationPreferences();
const save = useSetPreference();
const reset = useResetPreference();

const opened = ref<Readonly<Record<string, boolean>>>({});
const editingType = ref<string | null>(null);
const panelOpen = ref(false);
const panelError = ref<string | null>(null);
const resettingCategory = ref<string | null>(null);

const offers = computed(() => preferences.data?.channels ?? []);
const unavailable = computed(() => unavailableChannels(offers.value).map(channel => t(`huvela.notifications.channels.${channel}`)));
const editing = computed<PreferenceView | null>(() => preferences.data?.types.find(item => item.type === editingType.value) ?? null);

/** A category's name; one this installation has no name for yet reads "Other". */
const categoryLabel = (key: string): string => (te(key) ? t(key) : t('huvela.notifications.categories.other'));
const groupsOf = (types: readonly PreferenceView[]) => groupByCategory(types, categoryLabel);
const isOpen = (key: string): boolean => opened.value[key] ?? false;
const setOpen = (key: string, value: boolean) => {
  opened.value = { ...opened.value, [key]: value };
};

function savedToast() {
  toast.add({ title: t('huvela.notifications.preferences.saved'), color: 'success', icon: 'i-lucide-check' });
}

function failedToast(message: string | undefined) {
  toast.add({ title: message ?? t('huvela.notifications.preferences.failed'), color: 'error', icon: 'i-lucide-circle-alert' });
}

async function toggleType(item: PreferenceView, on: boolean) {
  const saved = await save.run({ type: item.type, muted: mutedWhenEnabled(item, on) });
  if (saved) savedToast();
  else failedToast(save.message);
  await preferences.refresh();
}

function edit(item: PreferenceView) {
  editingType.value = item.type;
  panelError.value = null;
  panelOpen.value = true;
}

async function saveDelivery(channels: Channel[]) {
  const item = editing.value;
  if (!item) return;
  const saved = await save.run({ type: item.type, muted: mutedFor(item, channels) });
  if (!saved) {
    panelError.value = save.message ?? t('huvela.notifications.preferences.failed');
    return;
  }
  panelOpen.value = false;
  savedToast();
  await preferences.refresh();
}

async function resetType() {
  const item = editing.value;
  if (!item) return;
  const done = await reset.run({ type: item.type });
  if (!done) {
    panelError.value = reset.message ?? t('huvela.notifications.preferences.failed');
    return;
  }
  panelOpen.value = false;
  toast.add({ title: t('huvela.notifications.preferences.reset_done'), color: 'success', icon: 'i-lucide-rotate-ccw' });
  await preferences.refresh();
}

async function resetCategory(key: string) {
  resettingCategory.value = key;
  const done = await reset.run({ category: key });
  resettingCategory.value = null;
  if (done) toast.add({ title: t('huvela.notifications.preferences.reset_done'), color: 'success', icon: 'i-lucide-rotate-ccw' });
  else failedToast(reset.message);
  await preferences.refresh();
}

function offLabel(item: PreferenceView): string {
  return item.organizationChannels.length === 0 ? t('huvela.notifications.preferences.off_by_organization') : t('huvela.notifications.preferences.off');
}
</script>

<template>
  <ImansPage
    id="huvela-me-notification-preferences"
    width="medium"
  >
    <div class="flex flex-col gap-6">
      <p class="text-muted">
        {{ t('huvela.notifications.preferences.intro') }}
      </p>
      <UAlert
        v-if="unavailable.length > 0"
        icon="i-lucide-mail-x"
        color="neutral"
        variant="soft"
        :title="t('huvela.notifications.delivery.unavailable_title')"
        :description="t('huvela.notifications.delivery.unavailable_description', { channels: unavailable.join(', ') })"
      />
      <HuvelaRegion
        :query="preferences"
        :empty="{ icon: 'i-lucide-bell', title: t('huvela.notifications.preferences.empty.title'), description: t('huvela.notifications.preferences.empty.description') }"
      >
        <template #default="{ data }">
          <div class="flex flex-col gap-3">
            <NotificationCategoryCard
              v-for="group in groupsOf(data.types)"
              :key="group.key"
              :open="isOpen(group.key)"
              :label="categoryLabel(group.key)"
              :icon="categoryIcon(group.key)"
              :count="group.types.length"
              :locked="group.locked"
              :customised="group.customised"
              :single="group.types.length === 1"
              :resettable="group.customised && group.types.length > 1"
              :reset-label="t('huvela.notifications.preferences.reset')"
              :resetting="resettingCategory === group.key"
              @update:open="(value) => setOpen(group.key, value)"
              @reset="resetCategory(group.key)"
            >
              <ul
                role="list"
                class="divide-y divide-default"
              >
                <li
                  v-for="item in group.types"
                  :key="item.type"
                >
                  <NotificationTypeRow
                    :label="t(item.labelKey)"
                    :description="item.descriptionKey ? t(item.descriptionKey) : null"
                    :customised="item.customised"
                    :summary="deliverySummary(item, data.channels)"
                    :off-label="offLabel(item)"
                    :locked-label="item.requiredChannels.length > 0 ? t('huvela.notifications.preferences.mandatory_help') : null"
                  >
                    <template #controls>
                      <USwitch
                        v-if="!item.mandatory"
                        :model-value="item.channels.length > 0"
                        :disabled="save.pending || item.organizationChannels.length === 0"
                        :aria-label="t('huvela.notifications.preferences.receive', { name: t(item.labelKey) })"
                        @update:model-value="(on) => toggleType(item, on)"
                      />
                      <ImansIconButton
                        icon="i-lucide-sliders-horizontal"
                        :label="t('huvela.notifications.delivery.edit')"
                        :disabled="item.organizationChannels.length === 0"
                        @click="edit(item)"
                      />
                    </template>
                  </NotificationTypeRow>
                </li>
              </ul>
            </NotificationCategoryCard>
          </div>
        </template>
      </HuvelaRegion>
    </div>
    <DeliveryPanel
      v-if="editing"
      v-model:open="panelOpen"
      :title="t(editing.labelKey)"
      :intro="t('huvela.notifications.preferences.panel_intro')"
      :offers="offers"
      :selected="editing.channels"
      :required="editing.requiredChannels"
      :allowed="editing.organizationChannels"
      :resettable="editing.customised"
      :reset-label="t('huvela.notifications.preferences.reset_type')"
      :pending="save.pending || reset.pending"
      :error="panelError"
      @save="saveDelivery"
      @reset="resetType"
    />
  </ImansPage>
</template>
