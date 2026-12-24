<script setup lang="ts">
/**
 * My Spaces (`/huvela/spaces`): the Company Space and the Rule-bound Spaces the reader belongs to
 * today, each opening its own feed. Nobody joins or leaves a Rule-bound Space. The reader also
 * finds Communities here and creates or asks for one.
 */
import { ref } from 'vue';
import { spaceName, useSpaces } from '../../../areas/intranet';
import { HuvelaRegion, useHuvelaCommand } from '../../../kernel/screens';

definePageMeta({
  layout: 'shell',
  breadcrumb: [{ labelKey: 'huvela.intranet.nav.intranet', to: '/huvela/feed' }, { labelKey: 'huvela.intranet.breadcrumbs.spaces' }],
  permission: 'huvela.intranet.view',
});

const { t } = useI18n();
const mine = useSpaces({ view: 'mine' });
const discover = useSpaces({ view: 'discover' });
const open = ref(false);
const name = ref('');
const mode = ref<'open' | 'closed'>('open');
const requested = ref(false);
const create = useHuvelaCommand<{ name: string; mode: 'open' | 'closed' }, { status: 'created' | 'requested'; id: string }>('POST', '/api/huvela/ui/intranet/communities');
async function submit() {
  const result = await create.run({ name: name.value, mode: mode.value });
  if (!result) return;
  requested.value = result.status === 'requested';
  open.value = false;
  name.value = '';
  await Promise.all([mine.refresh(), discover.refresh()]);
}
</script>

<template>
  <ImansPage
    id="huvela-spaces"
    width="medium"
  >
    <template #intro>
      <ImansPageIntro
        icon="i-lucide-layout-grid"
        :title="t('huvela.intranet.breadcrumbs.spaces')"
        :description="t('huvela.intranet.spaces.mine.description')"
      />
    </template>
    <UButton
      :label="t('huvela.intranet.communities.create')"
      icon="i-lucide-plus"
      @click="open = true"
    />
    <p
      v-if="requested"
      role="status"
    >
      {{ t('huvela.intranet.communities.requested') }}
    </p>
    <ImansFormSlideover
      v-model:open="open"
      :title="t('huvela.intranet.communities.create')"
      form-id="create-community"
      :loading="create.pending"
      :dirty="name.length > 0"
    >
      <form
        id="create-community"
        class="flex flex-col gap-4"
        @submit.prevent="submit"
      >
        <ImansFormError
          v-if="create.message"
          :message="create.message"
        />
        <UFormField
          :label="t('huvela.intranet.spaces.fields.name')"
          name="name"
          required
        >
          <UInput
            v-model="name"
            :maxlength="120"
            required
          />
        </UFormField>
        <UFormField
          :label="t('huvela.intranet.communities.mode')"
          name="mode"
          required
        >
          <URadioGroup
            v-model="mode"
            :items="[{ value: 'open', label: t('huvela.intranet.communities.open') }, { value: 'closed', label: t('huvela.intranet.communities.closed') }]"
          />
        </UFormField>
      </form>
    </ImansFormSlideover>
    <HuvelaRegion
      :query="mine"
      :empty="{ icon: 'i-lucide-layout-grid', title: t('huvela.intranet.spaces.mine.empty_title'), description: t('huvela.intranet.spaces.mine.empty_description') }"
    >
      <template #default="{ data }">
        <ul class="flex flex-col divide-y divide-default">
          <li
            v-for="item in data.items"
            :key="item.id"
          >
            <NuxtLink
              :to="`/huvela/spaces/${item.id}`"
              class="flex min-h-16 flex-col justify-center gap-1 rounded-md px-2 py-3 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
            >
              <span class="font-medium text-highlighted">{{ spaceName(item, t) }}</span>
              <span
                v-if="item.builtIn || item.description"
                class="text-sm text-muted"
              >{{ item.builtIn ? t('huvela.intranet.spaces.company_description') : item.description }}</span>
            </NuxtLink>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
    <h2 class="font-heading text-lg font-semibold">
      {{ t('huvela.intranet.communities.discover') }}
    </h2>
    <HuvelaRegion :query="discover">
      <template #default="{ data }">
        <ul class="flex flex-col divide-y divide-default">
          <li
            v-for="item in data.items"
            :key="item.id"
          >
            <NuxtLink
              :to="`/huvela/spaces/${item.id}`"
              class="flex min-h-16 items-center justify-between gap-2 py-3 text-highlighted hover:underline"
            >
              {{ item.name }}
              <UBadge
                v-if="item.joinMode"
                color="neutral"
                variant="subtle"
                :label="t(`huvela.intranet.communities.${item.joinMode}`)"
              />
            </NuxtLink>
          </li>
        </ul>
      </template>
    </HuvelaRegion>
  </ImansPage>
</template>
