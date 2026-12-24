<script setup lang="ts">
/**
 * Settings › Notifications: every Notification type by Notification Category, in the same
 * collapsible cards and rows as a person's preferences, with the Organization's controls: a switch
 * that sends the type or not, its default channels as chips, a Sensitive badge, and the delivery
 * panel for the defaults. A mandatory type stays on and keeps the app channel (Required, locked
 * with the reason). Default or Custom compares with the type's defaults in code, and Reset saves
 * those defaults again through the same command. Each change is saved at once, against the version
 * the page read, and audited. Below, the Contact Window: when external channels may reach people.
 */
import { computed, ref } from 'vue';
import {
  type Channel, type ChannelOffer, type TypeSettingView, ContactWindowSettings, DeliveryPanel, NotificationCategoryCard, NotificationTypeRow, categoryIcon, deliverySummary,
  groupByCategory, settingDefaults, settingWhenEnabled, settingWithChannels, unavailableChannels, useNotificationSettings, useSetNotificationSetting,
} from '../../../kernel/notifications';
import { HuvelaRegion } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.notifications.nav.settings' }],
  permission: 'huvela.notifications.manage',
});

const { t, te } = useI18n();
const toast = useToast();
const settings = useNotificationSettings();
const save = useSetNotificationSetting();

const opened = ref<Readonly<Record<string, boolean>>>({});
const editingType = ref<string | null>(null);
const panelOpen = ref(false);
const panelError = ref<string | null>(null);
const resettingCategory = ref<string | null>(null);

const offers = computed(() => settings.data?.channels ?? []);
const unavailable = computed(() => unavailableChannels(offers.value).map(channel => t(`huvela.notifications.channels.${channel}`)));
const editing = computed<TypeSettingView | null>(() => settings.data?.types.find(item => item.type === editingType.value) ?? null);

/** A category's name; one this installation has no name for yet reads "Other". */
const categoryLabel = (key: string): string => (te(key) ? t(key) : t('huvela.notifications.categories.other'));
const groupsOf = (types: readonly TypeSettingView[]) => groupByCategory(types, categoryLabel);
const isOpen = (key: string): boolean => opened.value[key] ?? false;
const setOpen = (key: string, value: boolean) => {
  opened.value = { ...opened.value, [key]: value };
};

/** Saves one type's setting against the version read; the message when it was refused. */
async function apply(setting: TypeSettingView, change: { enabled: boolean; channels: Channel[] }): Promise<string | null> {
  const saved = await save.run({ type: setting.type, ...change }, { expectedVersion: setting.version });
  return saved ? null : save.message ?? t('huvela.notifications.settings.failed');
}

async function toggleType(setting: TypeSettingView, on: boolean) {
  const refused = await apply(setting, settingWhenEnabled(setting, on));
  if (refused) toast.add({ title: refused, color: 'error', icon: 'i-lucide-circle-alert' });
  else toast.add({ title: t('huvela.notifications.settings.saved'), color: 'success', icon: 'i-lucide-check' });
  await settings.refresh();
}

function edit(setting: TypeSettingView) {
  editingType.value = setting.type;
  panelError.value = null;
  panelOpen.value = true;
}

async function finishPanel(refused: string | null, done: string) {
  if (refused) {
    panelError.value = refused;
    return;
  }
  panelOpen.value = false;
  toast.add({ title: done, color: 'success', icon: 'i-lucide-check' });
  await settings.refresh();
}

async function saveDelivery(channels: Channel[]) {
  const setting = editing.value;
  if (!setting) return;
  await finishPanel(await apply(setting, settingWithChannels(setting, channels)), t('huvela.notifications.settings.saved'));
}

async function resetType() {
  const setting = editing.value;
  if (!setting) return;
  await finishPanel(await apply(setting, settingDefaults(setting)), t('huvela.notifications.settings.reset_done'));
}

/** Puts every customised type of a category back to its defaults, one saved command each. */
async function resetCategory(types: readonly TypeSettingView[], key: string) {
  resettingCategory.value = key;
  let refused: string | null = null;
  for (const setting of types.filter(item => item.customised)) {
    refused = await apply(setting, settingDefaults(setting));
    if (refused) break;
  }
  resettingCategory.value = null;
  if (refused) toast.add({ title: refused, color: 'error', icon: 'i-lucide-circle-alert' });
  else toast.add({ title: t('huvela.notifications.settings.reset_done'), color: 'success', icon: 'i-lucide-rotate-ccw' });
  await settings.refresh();
}

function summaryOf(setting: TypeSettingView, offerList: readonly ChannelOffer[]) {
  return setting.enabled ? deliverySummary(setting, offerList) : [];
}
</script>

<template>
  <ImansPage
    id="huvela-notification-settings"
    width="medium"
  >
    <div class="flex flex-col gap-6">
      <p class="text-muted">
        {{ t('huvela.notifications.settings.intro') }}
      </p>
      <UAlert
        v-if="unavailable.length > 0"
        icon="i-lucide-mail-x"
        color="neutral"
        variant="soft"
        :title="t('huvela.notifications.delivery.unavailable_title')"
        :description="t('huvela.notifications.delivery.unavailable_description_organization', { channels: unavailable.join(', ') })"
      />
      <HuvelaRegion
        :query="settings"
        :empty="{ icon: 'i-lucide-bell-ring', title: t('huvela.notifications.settings.empty.title'), description: t('huvela.notifications.settings.empty.description') }"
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
              :reset-label="t('huvela.notifications.settings.reset')"
              :resetting="resettingCategory === group.key"
              @update:open="(value) => setOpen(group.key, value)"
              @reset="resetCategory(group.types, group.key)"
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
                    :sensitive="item.sensitive"
                    :summary="summaryOf(item, data.channels)"
                    :off-label="t('huvela.notifications.settings.off')"
                    :locked-label="item.mandatory ? t('huvela.notifications.settings.mandatory_help') : null"
                  >
                    <template #controls>
                      <USwitch
                        v-if="!item.mandatory"
                        :model-value="item.enabled"
                        :disabled="save.pending"
                        :aria-label="t('huvela.notifications.settings.send', { name: t(item.labelKey) })"
                        @update:model-value="(on) => toggleType(item, on)"
                      />
                      <ImansIconButton
                        icon="i-lucide-sliders-horizontal"
                        :label="t('huvela.notifications.delivery.edit_defaults')"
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
      <ContactWindowSettings />
    </div>
    <DeliveryPanel
      v-if="editing"
      v-model:open="panelOpen"
      :title="t(editing.labelKey)"
      :intro="t('huvela.notifications.settings.panel_intro')"
      :offers="offers"
      :selected="editing.enabled ? editing.channels : []"
      :required="editing.requiredChannels"
      :resettable="editing.customised"
      :reset-label="t('huvela.notifications.settings.reset_type')"
      :pending="save.pending"
      :error="panelError"
      @save="saveDelivery"
      @reset="resetType"
    />
  </ImansPage>
</template>
