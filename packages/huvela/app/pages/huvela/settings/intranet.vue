<script setup lang="ts">
/**
 * The intranet's settings (`/huvela/settings/intranet`). "Show opened detail" of the
 * Follow-up List, on by default for the Organization; a Legal Entity may turn it off and a Country
 * Pack may force it off. Turning it off hides the split between "not opened yet" and "opened, not
 * confirmed" at once, for published announcements too; turning it on reaches only announcements
 * published afterwards. The word list that holds posts and comments for a moderator.
 */
import { HuvelaRegion } from '../../../kernel/screens';
import { WordListSection, useFollowUpSettings, useSetFollowUpDetail } from '../../../areas/intranet';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' }, { labelKey: 'huvela.intranet.nav.settings' }],
  permission: 'huvela.intranet.configure',
});

const { t } = useI18n();
const toast = useToast();
const settings = useFollowUpSettings();
const setDetail = useSetFollowUpDetail();

async function change(legalEntityId: string | null, shown: boolean, version: number) {
  const done = await setDetail.run({ legalEntityId, shown }, { expectedVersion: version });
  if (!done) {
    toast.add({ title: setDetail.message ?? '', color: 'error' });
    await settings.refresh();
    return;
  }
  toast.add({ title: t(shown ? 'huvela.intranet.announcements.settings.turned_on' : 'huvela.intranet.announcements.settings.turned_off'), color: 'success' });
  await settings.refresh();
}
</script>

<template>
  <ImansPage
    id="huvela-settings-intranet"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-newspaper"
        :title="t('huvela.intranet.nav.settings')"
        :description="t('huvela.intranet.announcements.settings.description')"
      />
    </template>
    <HuvelaRegion :query="settings">
      <template #default="{ data }">
        <ImansFormSection
          :title="t('huvela.intranet.announcements.settings.title')"
          :description="t('huvela.intranet.announcements.settings.help')"
        >
          <USwitch
            :model-value="data.organization.shown"
            :label="t('huvela.intranet.announcements.settings.organization')"
            :description="t('huvela.intranet.announcements.settings.organization_help')"
            :disabled="setDetail.pending"
            @update:model-value="(value) => change(null, value, data.organization.version)"
          />
          <ul class="flex flex-col divide-y divide-default rounded-md border border-default">
            <li
              v-for="entity in data.legalEntities"
              :key="entity.id"
              class="flex min-h-16 flex-col gap-2 px-4 py-3 @3xl:flex-row @3xl:items-center @3xl:justify-between"
            >
              <span class="font-medium">{{ entity.name }}</span>
              <UBadge
                v-if="entity.forcedOff"
                icon="i-lucide-lock"
                color="neutral"
                variant="subtle"
                :label="t('huvela.intranet.announcements.settings.forced_off')"
              />
              <USwitch
                v-else
                :model-value="entity.shown"
                :label="t('huvela.intranet.announcements.settings.entity')"
                :disabled="setDetail.pending || !data.organization.shown"
                @update:model-value="(value) => change(entity.id, value, entity.version)"
              />
            </li>
          </ul>
        </ImansFormSection>
      </template>
    </HuvelaRegion>
    <WordListSection class="mt-6" />
  </ImansPage>
</template>
