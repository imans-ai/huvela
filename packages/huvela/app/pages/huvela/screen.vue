<script setup lang="ts">
/**
 * The Notice Screen (`/huvela/screen`; ADR 0173): what a Device enrolled as a Notice Screen shows
 * in a common area. Its reads admit only that Device's principal; until the Host serves a page to a
 * browser holding only a device credential (the device page route, a Host request), the page's
 * Permission is the one that enrols screens, and a Host User sees the no-access state of the feed.
 */
import { NoticeScreen } from '../../areas/intranet';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.intranet', to: '/huvela/feed' }, { labelKey: 'huvela.intranet.screens.notice.title' }],
  permission: 'huvela.intranet.configure',
});
</script>

<template>
  <ImansPage
    id="huvela-screen"
    width="full"
  >
    <NoticeScreen />
  </ImansPage>
</template>
