<script setup lang="ts">
/**
 * Settings → Policy documents → one policy: the HR follow-up, one bar per published version
 * counting the member list as accepted, pending, no sign-in, kiosk only or not applicable; choosing
 * a segment lists those people below, by name within the reader's access and as a count outside it.
 * An earlier Acceptance never counts for a newer version. An owner publishes a new version, which
 * asks everyone again, or adds people.
 */
import { ref } from 'vue';
import { PolicyFollowUp, PolicyForm, acceptedShare, usePolicyStatus } from '../../../../kernel/documents';
import { HuvelaRegion } from '../../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' },
    { labelKey: 'huvela.acceptance.nav.policies', to: '/huvela/settings/document-policies' },
    { labelKey: 'huvela.acceptance.policy.breadcrumb', dynamic: true },
  ],
  permission: 'huvela.policies.publish',
});

const { t } = useI18n();
const route = useRoute();
const status = usePolicyStatus(() => String(route.params.id));
const formMode = ref<'version' | 'members'>('version');
const formOpen = ref(false);

function openForm(mode: 'version' | 'members') {
  formMode.value = mode;
  formOpen.value = true;
}
</script>

<template>
  <ImansPage
    id="huvela-document-policy"
    width="wide"
    :title="status.data?.policy.title"
  >
    <HuvelaRegion
      :query="status"
      :not-found="{ icon: 'i-lucide-scroll-text', title: t('huvela.acceptance.policy.not_found.title'), description: t('huvela.acceptance.policy.not_found.description'), actionLabel: t('huvela.acceptance.policy.back'), actionTo: '/huvela/settings/document-policies' }"
    >
      <template #default="{ data }">
        <div class="flex flex-col gap-6">
          <p class="text-sm text-muted">
            {{ t('huvela.acceptance.policy.summary', { number: data.policy.versionNumber, level: t(`huvela.acceptance.levels.${data.policy.level}`), accepted: data.policy.accepted, members: data.policy.members, share: acceptedShare(data.policy) }) }}
          </p>
          <p
            v-if="data.policy.memberSource === 'audience'"
            class="text-sm text-muted"
          >
            {{ t('huvela.acceptance.policy.from_audience') }}
          </p>
          <div class="flex flex-wrap gap-3">
            <UButton
              :label="t('huvela.acceptance.policy.new_version')"
              icon="i-lucide-file-plus"
              color="primary"
              @click="openForm('version')"
            />
            <UButton
              :label="t('huvela.acceptance.policy.add_people')"
              icon="i-lucide-user-plus"
              color="neutral"
              variant="outline"
              @click="openForm('members')"
            />
          </div>
          <ImansSectionHeader
            :title="t('huvela.acceptance.follow_up.title')"
            :description="t('huvela.acceptance.follow_up.help')"
            :level="2"
          />
          <PolicyFollowUp :status="data" />
        </div>
        <PolicyForm
          v-model:open="formOpen"
          :mode="formMode"
          :policy="data.policy"
          @saved="status.refresh()"
        />
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
