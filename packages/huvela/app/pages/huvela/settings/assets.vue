<script setup lang="ts">
/**
 * Settings › Assets and access (`/huvela/settings/assets`): Asset Types, Kits, and the return grace
 * period with the shipping instructions a remote leaver sees. Custodians are Access Profiles given
 * by Grant (Settings › Access); with nobody in scope, the HR generalists are. Personal protective
 * equipment is not managed here. Work Resources join this page with the `work-access` group.
 */
import { ref } from 'vue';
import { AssetTypeForm, type AssetTypeRow, KitEditor, type KitRow, useAssetTypes, useEquipmentCommands, useEquipmentSettings, useKits } from '../../../areas/assets';
import { HuvelaRegion, watchScreenData } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.assets.nav.settings' }],
  permission: 'huvela.assets.configure',
});

const { t } = useI18n();
const types = useAssetTypes({ includeInactive: true });
const kits = useKits();
const settings = useEquipmentSettings();
const { saveSettings } = useEquipmentCommands();

const typeOpen = ref(false);
const editingType = ref<AssetTypeRow | null>(null);
const kitOpen = ref(false);
const editingKit = ref<KitRow | null>(null);
const graceDays = ref(10);
const shipping = ref('');
const settingsError = ref<string | null>(null);
watchScreenData(() => settings.data, (value) => {
  if (!value) return;
  graceDays.value = value.graceDays;
  shipping.value = value.shippingInstructions ?? '';
});

function editType(row: AssetTypeRow | null) {
  editingType.value = row;
  typeOpen.value = true;
}
function editKit(row: KitRow | null) {
  editingKit.value = row;
  kitOpen.value = true;
}
async function save() {
  const saved = await saveSettings.run({ graceDays: graceDays.value, shippingInstructions: shipping.value.trim() || null }, { expectedVersion: settings.data?.version ?? 0 });
  settingsError.value = saved ? null : saveSettings.message ?? null;
  if (saved) await settings.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-settings-assets"
    width="full"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-package-search"
        :title="t('huvela.assets.nav.settings')"
        :description="t('huvela.assets.equipment.settings.description')"
      />
    </template>
    <div class="flex flex-col gap-10">
      <section class="flex flex-col gap-2">
        <ImansSectionHeader :title="t('huvela.assets.equipment.settings.types')">
          <template #actions>
            <UButton
              icon="i-lucide-plus"
              :label="t('huvela.assets.equipment.type_form.create_title')"
              @click="editType(null)"
            />
          </template>
        </ImansSectionHeader>
        <HuvelaRegion :query="types">
          <template #default="{ data }">
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="row in data"
                :key="row.id"
                class="flex min-h-16 items-center justify-between gap-2 py-3"
              >
                <div class="flex flex-col">
                  <span class="font-medium">{{ row.name }}</span>
                  <span class="text-sm text-muted">{{ t(`huvela.assets.equipment.trackings.${row.tracking}`) }}<template v-if="!row.active"> · {{ t('huvela.assets.equipment.settings.inactive') }}</template></span>
                </div>
                <UButton
                  color="neutral"
                  variant="outline"
                  :label="t('huvela.assets.equipment.settings.edit')"
                  @click="editType(row)"
                />
              </li>
            </ul>
          </template>
        </HuvelaRegion>
        <p class="text-sm text-muted">
          {{ t('huvela.assets.equipment.type_form.ppe_note') }}
        </p>
      </section>
      <section class="flex flex-col gap-2">
        <ImansSectionHeader :title="t('huvela.assets.equipment.settings.kits')">
          <template #actions>
            <UButton
              icon="i-lucide-plus"
              :label="t('huvela.assets.equipment.kit_form.create_title')"
              @click="editKit(null)"
            />
          </template>
        </ImansSectionHeader>
        <HuvelaRegion
          :query="kits"
          :empty="{ icon: 'i-lucide-package', title: t('huvela.assets.equipment.settings.kits_empty_title'), description: t('huvela.assets.equipment.settings.kits_empty_description') }"
        >
          <template #default="{ data }">
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="row in data"
                :key="row.id"
                class="flex min-h-16 items-center justify-between gap-2 py-3"
              >
                <div class="flex flex-col">
                  <span class="font-medium">{{ row.name }}</span>
                  <span class="text-sm text-muted">{{ t('huvela.assets.equipment.settings.kit_lines', { count: row.lines.length }, row.lines.length) }}</span>
                </div>
                <UButton
                  color="neutral"
                  variant="outline"
                  :label="t('huvela.assets.equipment.settings.edit')"
                  @click="editKit(row)"
                />
              </li>
            </ul>
          </template>
        </HuvelaRegion>
      </section>
      <section class="flex flex-col gap-4">
        <ImansSectionHeader :title="t('huvela.assets.equipment.settings.returns')" />
        <UFormField
          name="graceDays"
          :label="t('huvela.assets.equipment.fields.grace_days')"
          :description="t('huvela.assets.equipment.settings.grace_help')"
        >
          <UInputNumber
            v-model="graceDays"
            :min="0"
            :max="365"
          />
        </UFormField>
        <UFormField
          name="shippingInstructions"
          :label="t('huvela.assets.equipment.fields.shipping_instructions')"
        >
          <UTextarea
            v-model="shipping"
            class="w-full"
            :rows="3"
          />
        </UFormField>
        <ImansFormError :message="settingsError" />
        <UButton
          class="self-start"
          :loading="saveSettings.pending"
          :label="t('huvela.assets.equipment.form.save')"
          @click="save()"
        />
      </section>
    </div>
    <AssetTypeForm
      v-model:open="typeOpen"
      :type="editingType"
      @saved="types.refresh()"
    />
    <KitEditor
      v-model:open="kitOpen"
      :kit="editingKit"
      @saved="kits.refresh()"
    />
  </ImansPage>
</template>
