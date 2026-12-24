import { defineManifestFragment } from './fragment';

const EVERYONE = ['huvela.recognition.use'] as const;
const SPECIALISTS = ['huvela.recognition.moderate'] as const;
const ADMINISTRATORS = ['huvela.recognition.configure'] as const;

/**
 * Manifest fragment of the `recognition` area: the Permissions and navigation: the wall, my
 * recognitions and moderation. Its settings are a section of climate's
 * `/huvela/settings/engagement` (`RecognitionSettingsSection`).
 */
export const fragment = defineManifestFragment({
  permissions: [
    { code: 'huvela.recognition.use', labelKey: 'huvela.recognition.permissions.use', group: 'recognition' },
    { code: 'huvela.recognition.moderate', labelKey: 'huvela.recognition.permissions.moderate', group: 'recognition' },
    { code: 'huvela.recognition.configure', labelKey: 'huvela.recognition.permissions.configure', group: 'recognition' },
  ],
  suggestedRoles: {
    owner: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    admin: [...EVERYONE, ...SPECIALISTS, ...ADMINISTRATORS],
    editor: [...EVERYONE, ...SPECIALISTS],
    viewer: [...EVERYONE],
  },
  navItems: [
    { section: 'settings', order: 231, id: 'huvela-settings-recognition', labelKey: 'huvela.recognition.settings.title', to: '/huvela/settings/engagement#recognition', icon: 'i-lucide-hand-heart', permission: 'huvela.recognition.configure' },
    {
      section: 'talent',
      order: 40,
      id: 'huvela-recognition',
      labelKey: 'huvela.recognition.nav.group',
      icon: 'i-lucide-hand-heart',
      permission: 'huvela.recognition.use',
      children: [
        { id: 'huvela-recognition-wall', labelKey: 'huvela.recognition.nav.wall', to: '/huvela/recognition', icon: 'i-lucide-hand-heart', permission: 'huvela.recognition.use' },
        { id: 'huvela-recognition-mine', labelKey: 'huvela.recognition.nav.mine', to: '/huvela/recognition/mine', icon: 'i-lucide-heart', permission: 'huvela.recognition.use' },
        { id: 'huvela-recognition-moderation', labelKey: 'huvela.recognition.nav.moderation', to: '/huvela/recognition/moderation', icon: 'i-lucide-shield-alert', permission: 'huvela.recognition.moderate' },
      ],
    },
  ],
});
