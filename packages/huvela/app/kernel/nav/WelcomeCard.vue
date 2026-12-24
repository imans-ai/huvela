<script setup lang="ts">
/**
 * The welcome card, first on every viewer's Home: it names the Organization (or the demo group on
 * a demonstration Organization, with a notice that the data is fictional) and opens the two views.
 */
import type { WelcomeData } from './cards';

defineProps<{ data: WelcomeData }>();

const { t } = useI18n();
const session = useImansSession();
</script>

<template>
  <UCard>
    <ImansSectionHeader
      :title="t('huvela.nav.home.welcome.title', { name: data.name })"
      :description="data.viewerName ? t('huvela.nav.home.welcome.greeting', { name: data.viewerName }) : t('huvela.nav.home.welcome.greeting_anonymous')"
    />
    <UAlert
      v-if="data.demo"
      class="mb-4"
      color="neutral"
      variant="outline"
      icon="i-lucide-flask-conical"
      :description="t('huvela.nav.home.welcome.demo_notice')"
    />
    <div class="flex flex-col gap-2 @md:flex-row">
      <UButton
        :label="t('huvela.nav.home.welcome.open_me')"
        to="/huvela/me"
        icon="i-lucide-circle-user-round"
        color="neutral"
        variant="outline"
      />
      <UButton
        v-if="session.can('huvela.team.use')"
        :label="t('huvela.nav.home.welcome.open_team')"
        to="/huvela/team"
        icon="i-lucide-users-round"
        color="neutral"
        variant="outline"
      />
    </div>
  </UCard>
</template>
