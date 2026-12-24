<script setup lang="ts">
/**
 * For me: the landing of one's own pages. Phone-first: large links, no tables. A pre-hire or a
 * former worker sees only the rows their Actor Stage opens (ADR 0081).
 */
import { useAccess } from '../../../kernel/access';
import { HuvelaSectionLanding } from '../../../kernel/screens';
import { MyServiceBulletins } from '../../../areas/services';

definePageMeta({
  layout: 'shell',
  section: 'me',
  breadcrumb: [{ labelKey: 'huvela.nav.sections.me' }],
  permission: 'huvela.self.use',
});

const { t } = useI18n();
const { mayOpen } = useAccess();
</script>

<template>
  <ImansPage
    id="huvela-me"
    width="medium"
  >
    <div class="flex flex-col gap-4">
      <MyServiceBulletins />
      <HuvelaSectionLanding
        section="me"
        :opens="mayOpen"
        :nothing-for-you="{ title: t('huvela.nav.me.nothing.title'), description: t('huvela.nav.me.nothing.description') }"
      />
    </div>
  </ImansPage>
</template>
