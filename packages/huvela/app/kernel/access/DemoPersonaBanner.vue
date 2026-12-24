<script setup lang="ts">
import PersonaList from './PersonaList.vue';
import type { PersonaSession } from './demo-plugin';

const { t } = useI18n();
const installation = useState<boolean>('huvela-demo-installation');
const session = useState<PersonaSession>('huvela-persona-session');

async function changed() {
  await reloadNuxtApp({ ttl: 0 });
}
</script>

<template>
  <div
    v-if="installation || session?.personas.length"
    class="flex flex-wrap items-center justify-center gap-x-2 bg-warning/10 px-4 py-2 text-sm font-medium text-highlighted"
  >
    <span v-if="installation">{{ t('huvela.demo.installation') }}</span>
    <span v-if="session?.persona">
      {{ t('huvela.demo.acting_as', { name: session.persona.name, role: t(`huvela.demo.roles.${session.persona.key}`) }) }}
    </span>
    <UModal
      v-if="session?.personas.length"
      :title="t('huvela.access.home.personas.title')"
      :description="t('huvela.access.home.personas.description')"
    >
      <UButton
        variant="link"
        :label="t('huvela.demo.switch_persona')"
      />
      <template #body>
        <PersonaList
          :personas="session.personas"
          @changed="changed"
        />
      </template>
    </UModal>
  </div>
</template>
