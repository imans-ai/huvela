<script setup lang="ts">
/**
 * Settings → Access profiles → New: a profile of the Organization's own, started blank or from a
 * default profile, with its Basics, Capabilities and Data Classes, created from the sticky bar. A
 * page, not a slideover, because the capability picker is long.
 */
import { ProfileEditor, ProfileEditorBar, useProfileEditor } from '../../../../../kernel/access';

definePageMeta({
  layout: 'shell',
  section: 'settings',
  breadcrumb: [
    { labelKey: 'huvela.nav.sections.settings', to: '/huvela/settings' },
    { labelKey: 'huvela.access.nav.profiles', to: '/huvela/settings/access' },
    { labelKey: 'huvela.access.editor.new' },
  ],
  permission: 'huvela.access.manage',
});

const editor = useProfileEditor(null);
</script>

<template>
  <ImansPage
    id="huvela-access-profile-new"
    width="medium"
  >
    <ProfileEditor :editor="editor" />
    <template #footer>
      <ProfileEditorBar :editor="editor" />
    </template>
  </ImansPage>
</template>
