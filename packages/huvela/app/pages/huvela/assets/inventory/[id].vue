<script setup lang="ts">
/**
 * One Asset (`/huvela/assets/inventory/[id]`): its facts, its state, who holds it now and its
 * Custody history, as the viewer may see it (a holder outside the viewer's population shows as
 * withheld). A Custodian edits it or records its return.
 */
import { computed, ref } from 'vue';
import { AssetForm, EquipmentActionForm, HolderLine, useAsset } from '../../../../areas/assets';
import { HuvelaRegion } from '../../../../kernel/screens';
import { useTimeFormat } from '../../../../kernel/time';

definePageMeta({
  layout: 'shell',
  section: 'people',
  breadcrumb: [{ labelKey: 'huvela.assets.nav.inventory', to: '/huvela/assets/inventory' }, { labelKey: 'huvela.assets.breadcrumbs.asset' }],
  permission: 'huvela.assets.view',
});

const { t } = useI18n();
const format = useTimeFormat();
const route = useRoute();
const session = useImansSession();
const canManage = computed(() => session.can('huvela.assets.manage'));
const asset = useAsset(() => String(route.params.id));
const editOpen = ref(false);
const returnOpen = ref(false);
</script>

<template>
  <ImansPage
    id="huvela-assets-asset"
    width="full"
  >
    <HuvelaRegion :query="asset">
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <ImansPageIntro
            icon="i-lucide-box"
            :title="`${data.assetTypeName} · ${data.tag}`"
            :description="t(`huvela.assets.equipment.asset_states.${data.state}`)"
          />
          <dl class="grid gap-3 @3xl:grid-cols-3">
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.assets.equipment.fields.serial_number') }}
              </dt>
              <dd>{{ data.serialNumber ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.assets.equipment.fields.model') }}
              </dt>
              <dd>{{ data.model ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-sm text-muted">
                {{ t('huvela.assets.equipment.fields.holder') }}
              </dt>
              <dd>
                <HolderLine
                  v-if="data.holder?.kind === 'relationship'"
                  :holder="data.holder.card"
                />
                <span v-else-if="data.holder?.kind === 'work_location'">{{ t('huvela.assets.equipment.inventory.held_by_place') }}</span>
                <span v-else-if="data.holder?.kind === 'hidden'">{{ t('huvela.assets.equipment.inventory.holder_hidden') }}</span>
                <span v-else>—</span>
              </dd>
            </div>
          </dl>
          <div
            v-if="canManage"
            class="flex flex-wrap gap-2"
          >
            <UButton
              :label="t('huvela.assets.equipment.asset_form.edit_title')"
              color="neutral"
              variant="outline"
              @click="editOpen = true"
            />
            <UButton
              v-if="data.holder && data.holder.kind !== 'hidden'"
              :label="t('huvela.assets.equipment.actions.return_title')"
              @click="returnOpen = true"
            />
          </div>
          <section class="flex flex-col gap-2">
            <ImansSectionHeader :title="t('huvela.assets.equipment.asset.history')" />
            <ul class="flex flex-col divide-y divide-default">
              <li
                v-for="entry in data.history"
                :key="entry.custodyId"
                class="flex min-h-16 flex-col gap-1 py-3"
              >
                <template v-if="entry.hidden">
                  <span class="text-sm text-muted">{{ t('huvela.assets.equipment.inventory.holder_hidden') }}</span>
                </template>
                <template v-else>
                  <HolderLine
                    v-if="entry.holder"
                    :holder="entry.holder"
                  />
                  <span
                    v-else
                    class="text-sm"
                  >{{ t('huvela.assets.equipment.inventory.held_by_place') }}</span>
                  <span class="text-sm text-muted">{{ t('huvela.assets.equipment.asset.period', { from: entry.deliveredAt ? format.instant(entry.deliveredAt) : '—', to: entry.returnedAt ? format.instant(entry.returnedAt) : t('huvela.assets.equipment.asset.now') }) }}</span>
                  <span
                    v-if="entry.reason"
                    class="text-sm text-muted"
                  >{{ t(`huvela.assets.equipment.return_reasons.${entry.reason}`) }}{{ entry.conditionIn ? ` · ${t(`huvela.assets.equipment.conditions.${entry.conditionIn}`)}` : '' }}</span>
                </template>
              </li>
            </ul>
          </section>
          <AssetForm
            v-model:open="editOpen"
            :asset="data"
            @saved="asset.refresh()"
          />
          <EquipmentActionForm
            v-if="data.holder && data.holder.kind !== 'hidden'"
            v-model:open="returnOpen"
            action="return"
            :target="{ custodyId: data.holder.custodyId }"
            @saved="asset.refresh()"
          />
        </div>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
