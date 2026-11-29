import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    default_locale: 'en',
    permissions: ['tabCapture', 'offscreen', 'storage', 'activeTab', 'sidePanel'],
    host_permissions: ['https://api.alquran.cloud/*'],
    minimum_chrome_version: '116',
    action: {
      default_icon: {
        16: 'icon/16.png',
        32: 'icon/32.png',
      },
    },
    commands: {
      'toggle-capture': {
        suggested_key: {
          default: 'Alt+Shift+L',
          mac: 'Alt+Shift+L',
        },
        description: 'Toggle Quran audio transcription on active tab',
      },
    },
  },
});
