<script setup lang="ts">
/**
 * Settings → Access profiles → one profile: its Basics, Capabilities and Data Classes, saved from
 * the sticky bar as its next version, with the version the page was opened on (a change made
 * meanwhile is a conflict). Grants already given keep their version. Read-only for a retired
 * profile or without `huvela.access.manage`.
 */
import { computed, watch } from 'vue';
import { ProfileEditor, ProfileEditorBar, profileName, useProfileEditor } from '../../../../../kernel/access';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' },
    { labelKey: 'huvela.access.nav.profiles', to: '/huvela/settings/access' },
    { labelKey: 'huvela.access.editor.detail', dynamic: true },
  ],
  permission: 'huvela.access.view',
});

const { t } = useI18n();
const route = useRoute();
const { setBreadcrumbTitle } = useImansBreadcrumbs();
const id = computed(() => String(route.params.id));
const editor = useProfileEditor(id);

watch(() => editor.profile.value, (profile) => {
  setBreadcrumbTitle(profile ? profileName(profile, t) : null);
}, { immediate: true });
</script>

<template>
  <ImansPage
    id="huvela-access-profile"
    width="medium"
  >
    <ProfileEditor :editor="editor" />
    <template #footer>
      <ProfileEditorBar :editor="editor" />
    </template>
  </ImansPage>
</template>
