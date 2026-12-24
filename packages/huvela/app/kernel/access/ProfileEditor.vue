<script setup lang="ts">
/**
 * The body of the profile editor: three sections, Basics, Capabilities and Data Classes, on a
 * `medium` page, with the presets above Basics when creating and as a compact control in the
 * Capabilities section when editing, and the coherence warning above the picker with a one-click
 * fix for each inconsistent pick. The page renders `ProfileEditorBar` in its footer with the same
 * `editor` (`useProfileEditor`).
 */
import { computed } from 'vue';
import { HuvelaRegion } from '../screens';
import CapabilityPicker from './CapabilityPicker.vue';
import PresetPicker from './PresetPicker.vue';
import type { CoherenceIssue } from './catalogue';
import { PROFILES_PATH, type ProfileEditorState } from './editor';
import { DATA_CLASSES, type DataClass } from './forms';

const props = defineProps<{ editor: ProfileEditorState }>();

const { t } = useI18n();
const format = useImansFormat();
const form = props.editor.form;

const classLabel = (item: DataClass) => t(`huvela.access.classes.${item}`);
const classItems = computed(() => DATA_CLASSES.map(value => ({ value, label: classLabel(value) })));
const labels = computed(() => new Map(props.editor.capabilities.value.map(capability => [capability.code, capability.labelKey])));
const capabilityName = (code: string) => {
  const key = labels.value.get(code);
  return key ? t(key) : code;
};

function issueText(issue: CoherenceIssue): string {
  return issue.kind === 'needs_read'
    ? t('huvela.access.coherence.needs_read', { capability: capabilityName(issue.code), read: capabilityName(issue.fix.capability) })
    : t('huvela.access.coherence.needs_class', { capability: capabilityName(issue.code), dataClass: classLabel(issue.fix.dataClass) });
}

function fixLabel(issue: CoherenceIssue): string {
  return issue.kind === 'needs_read'
    ? t('huvela.access.coherence.add', { item: capabilityName(issue.fix.capability) })
    : t('huvela.access.coherence.add', { item: classLabel(issue.fix.dataClass) });
}

const notFound = computed(() => ({
  icon: 'i-lucide-shield-x',
  title: t('huvela.access.editor.not_found.title'),
  description: t('huvela.access.editor.not_found.description'),
  actionLabel: t('huvela.access.editor.not_found.action'),
  actionTo: PROFILES_PATH,
}));
</script>

<template>
  <HuvelaRegion
    :query="editor.query"
    :not-found="notFound"
  >
    <template #default>
      <div class="flex flex-col gap-6">
        <UAlert
          v-if="editor.retired.value"
          color="info"
          variant="subtle"
          icon="i-lucide-archive"
          :title="t('huvela.access.editor.retired.title')"
          :description="t('huvela.access.editor.retired.description', { date: editor.profile.value?.retiredAt ? format.date(editor.profile.value.retiredAt.slice(0, 10)) : '' })"
        />
        <UAlert
          v-else-if="editor.readOnly.value"
          color="info"
          variant="subtle"
          icon="i-lucide-lock"
          :title="t('huvela.access.editor.read_only.title')"
          :description="t('huvela.access.editor.read_only.description')"
        />
        <UForm
          :id="form.id"
          :ref="form.id"
          :schema="form.schema"
          :state="form.state"
          class="flex flex-col gap-10"
          @submit="editor.save()"
        >
          <PresetPicker
            v-if="editor.mode === 'create'"
            :presets="editor.presets.value"
            @apply="editor.applyPreset"
          />
          <ImansFormSection
            :title="t('huvela.access.editor.basics.title')"
            :description="editor.isDefault.value ? t('huvela.access.editor.basics.description_default') : t('huvela.access.editor.basics.description')"
          >
            <UFormField
              name="name"
              :label="t('huvela.access.editor.fields.name')"
              :required="!editor.isDefault.value"
            >
              <p
                v-if="editor.isDefault.value"
                class="text-sm text-default"
              >
                {{ form.state.name }}
              </p>
              <UInput
                v-else
                v-model="form.state.name"
                :disabled="editor.readOnly.value"
                autocomplete="off"
                :placeholder="t('huvela.access.editor.fields.name_placeholder')"
                class="w-full"
              />
            </UFormField>
            <UFormField
              name="description"
              :label="t('huvela.access.editor.fields.description')"
              :hint="editor.isDefault.value ? undefined : t('huvela.access.fields.optional')"
            >
              <p
                v-if="editor.isDefault.value"
                class="text-sm text-default"
              >
                {{ editor.description.value || t('huvela.access.editor.fields.no_description') }}
              </p>
              <UTextarea
                v-else
                v-model="form.state.description"
                :disabled="editor.readOnly.value"
                :rows="3"
                autocomplete="off"
                :placeholder="t('huvela.access.editor.fields.description_placeholder')"
                class="w-full"
              />
            </UFormField>
            <UFormField
              v-if="editor.mode === 'edit' && !editor.readOnly.value"
              name="note"
              :label="t('huvela.access.editor.fields.note')"
              :hint="t('huvela.access.fields.optional')"
              :description="t('huvela.access.editor.fields.note_help')"
            >
              <UInput
                v-model="form.state.note"
                autocomplete="off"
                class="w-full"
              />
            </UFormField>
            <dl
              v-if="editor.profile.value"
              class="flex flex-wrap items-start gap-6"
            >
              <div class="flex flex-col gap-1">
                <dt class="label-caps text-dimmed">
                  {{ t('huvela.access.editor.fields.version') }}
                </dt>
                <dd class="text-sm tabular-nums text-default">
                  {{ t('huvela.access.profiles.version', { number: editor.profile.value.version }) }}
                </dd>
              </div>
              <div class="flex flex-col gap-1">
                <dt class="label-caps text-dimmed">
                  {{ t('huvela.access.editor.fields.kind') }}
                </dt>
                <dd class="text-sm text-default">
                  {{ editor.isDefault.value ? t('huvela.access.profiles.default') : t('huvela.access.profiles.custom') }}
                </dd>
              </div>
              <div class="flex flex-col gap-1">
                <dt class="label-caps text-dimmed">
                  {{ t('huvela.access.profiles.grants_in_force') }}
                </dt>
                <dd class="text-sm tabular-nums text-default">
                  {{ t('huvela.access.profiles.grant_count', editor.profile.value.grantsInForce) }}
                </dd>
              </div>
            </dl>
          </ImansFormSection>
          <ImansFormSection
            :title="t('huvela.access.editor.capabilities.title')"
            :description="t('huvela.access.editor.capabilities.description')"
          >
            <template
              v-if="editor.mode === 'edit' && !editor.readOnly.value"
              #actions
            >
              <PresetPicker
                compact
                :presets="editor.presets.value"
                @apply="editor.applyPreset"
              />
            </template>
            <UAlert
              v-if="editor.issues.value.length > 0"
              color="warning"
              variant="subtle"
              icon="i-lucide-triangle-alert"
              :title="t('huvela.access.coherence.title', editor.issues.value.length)"
            >
              <template #description>
                <div class="flex flex-col gap-2">
                  <p>{{ t('huvela.access.coherence.description') }}</p>
                  <ul class="flex flex-col gap-2">
                    <li
                      v-for="issue in editor.issues.value"
                      :key="`${issue.kind}:${issue.code}:${issue.kind === 'needs_read' ? issue.fix.capability : issue.fix.dataClass}`"
                      class="flex flex-wrap items-center justify-between gap-2"
                    >
                      <span>{{ issueText(issue) }}</span>
                      <UButton
                        v-if="!editor.readOnly.value"
                        :label="fixLabel(issue)"
                        color="warning"
                        variant="soft"
                        @click="editor.fix([issue])"
                      />
                    </li>
                  </ul>
                </div>
              </template>
              <template
                v-if="!editor.readOnly.value && editor.issues.value.length > 1"
                #actions
              >
                <UButton
                  :label="t('huvela.access.coherence.fix_all')"
                  color="warning"
                  variant="outline"
                  @click="editor.fix(editor.issues.value)"
                />
              </template>
            </UAlert>
            <UFormField name="capabilities">
              <CapabilityPicker
                v-model="form.state.capabilities"
                :capabilities="editor.capabilities.value"
                :disabled="editor.readOnly.value"
                :open-holding="editor.openHolding.value"
              />
            </UFormField>
          </ImansFormSection>
          <ImansFormSection
            :title="t('huvela.access.editor.classes.title')"
            :description="t('huvela.access.editor.classes.description')"
          >
            <UFormField
              name="dataClasses"
              :label="t('huvela.access.fields.data_classes')"
            >
              <UCheckboxGroup
                v-model="form.state.dataClasses"
                :items="classItems"
                :disabled="editor.readOnly.value"
              />
            </UFormField>
          </ImansFormSection>
          <ImansFormError :message="form.formError.value" />
        </UForm>
      </div>
    </template>
  </HuvelaRegion>
</template>
