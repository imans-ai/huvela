<script setup lang="ts">
import { HuvelaRegion } from '../../../kernel/screens';
import { type Interest, interests, useFormerPortal, useMembershipCommands } from './queries';

const { t } = useI18n();
const key = 'huvela.journeys.alumni';
const query = useFormerPortal();
const commands = useMembershipCommands();
const form = reactive({ email: '', phone: '', interests: [] as Interest[] });
const options = computed(() => interests.map(value => ({ value, label: t(`${key}.interests.${value}`) })));

async function join(requestId: string) {
  const result = await commands.enrol.run({ requestId, email: form.email.trim() || null, phone: form.phone.trim() || null, interests: form.interests });
  if (result) await query.refresh();
}

async function leave(version: number) {
  await commands.withdraw.run({}, { expectedVersion: version });
  if (!commands.withdraw.failure) await query.refresh();
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <ImansPageIntro
      icon="i-lucide-users-round"
      :title="t(`${key}.mine`)"
      :description="t(`${key}.description`)"
    />
    <HuvelaRegion :query="query">
      <template #default="{ data }">
        <div class="flex flex-col gap-4">
          <template v-if="data.membership">
            <p>{{ data.membership.email ?? data.membership.phone }}</p>
            <UButton
              class="self-start"
              color="neutral"
              variant="outline"
              :label="t(`${key}.withdraw`)"
              :loading="commands.withdraw.pending"
              @click="leave(data.membership.version)"
            />
          </template>
          <template v-else-if="data.terms.find((term) => term.accepted)">
            <UFormField :label="t(`${key}.email`)">
              <UInput
                v-model="form.email"
                type="email"
              />
            </UFormField>
            <UFormField :label="t(`${key}.phone`)">
              <UInput
                v-model="form.phone"
                type="tel"
              />
            </UFormField>
            <UFormField :label="t(`${key}.interest`)">
              <USelect
                v-model="form.interests"
                :items="options"
                multiple
              />
            </UFormField>
            <UButton
              v-for="term in data.terms.filter((item) => item.accepted)"
              :key="term.id"
              class="self-start"
              :label="t(`${key}.enrol`, { title: term.title ?? t(`${key}.terms`) })"
              :disabled="(!form.email && !form.phone) || !form.interests.length"
              :loading="commands.enrol.pending"
              @click="join(term.id)"
            />
          </template>
          <p
            v-else
            class="text-sm text-muted"
          >
            {{ t(`${key}.instructions`) }}
          </p>
          <UButton
            v-if="data.terms.some((term) => !term.accepted)"
            class="self-start"
            to="/huvela/me/policies"
            variant="outline"
            :label="t(`${key}.terms`)"
          />
          <UAlert
            v-if="commands.enrol.message || commands.withdraw.message"
            color="error"
            :title="commands.enrol.message ?? commands.withdraw.message"
          />
          <h2 class="font-semibold">
            {{ t(`${key}.receipts`) }}
          </h2>
          <ul
            v-if="data.receipts.length"
            class="flex flex-col gap-2"
          >
            <li
              v-for="receipt in data.receipts"
              :key="receipt.id"
              class="flex min-h-16 items-center rounded-md border border-default p-3"
            >
              {{ receipt.title ?? t(`${key}.receipt`) }}
            </li>
          </ul>
          <p
            v-else
            class="text-sm text-muted"
          >
            {{ t(`${key}.no_receipts`) }}
          </p>
        </div>
      </template>
    </HuvelaRegion>
  </div>
</template>
