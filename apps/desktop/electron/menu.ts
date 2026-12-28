import { app, Menu, nativeImage, type MenuItemConstructorOptions, type NativeImage } from 'electron';
import type { MenuCommand, NativeMenuState } from './shared';

const isMac = process.platform === 'darwin';
const iconCache = new Map<string, NativeImage | undefined>();

/** Loads a native macOS system template icon (16x16) for menu items, cached per name. */
function macIcon(name: string): NativeImage | undefined {
  if (!isMac) return undefined;
  if (iconCache.has(name)) return iconCache.get(name);
  try {
    const raw = nativeImage.createFromNamedImage(name);
    if (raw.isEmpty()) {
      iconCache.set(name, undefined);
      return undefined;
    }
    const sized = raw.resize({ width: 16, height: 16 });
    sized.setTemplateImage(true);
    iconCache.set(name, sized);
    return sized;
  } catch {
    iconCache.set(name, undefined);
    return undefined;
  }
}

const DEFAULT_STATE: NativeMenuState = {
  canUndo: false,
  canRedo: false,
  hasSource: false,
  sourceVisible: true,
  sourceLocked: false,
  canMoveSourceUp: false,
  canMoveSourceDown: false,
  canDeleteScene: false,
  sceneMuted: false,
  studioMode: false,
  multiview: false,
  multiviewWindow: false,
  safeAreas: false,
  portrait: false,
  theme: 'dark',
  language: 'en',
  streaming: false,
  recording: false,
  virtualcam: false,
  streamArmed: true,
  recordArmed: true,
  hasFolder: false,
  hasInfo: false,
  desktopMuted: false,
  micMuted: false,
  phoneMuted: false,
  scenes: [],
  phones: [],
  profiles: [],
};

const SOURCE_ITEMS: { type: Extract<MenuCommand, { type: 'add-source' }>['sourceType']; label: string; icon: string }[] = [
  { type: 'display', label: 'Display Capture', icon: 'NSComputer' },
  { type: 'window', label: 'Window Capture', icon: 'NSApplicationIcon' },
  { type: 'wificam', label: 'Wi-Fi Camera (Phone)', icon: 'NSNetwork' },
  { type: 'ipcam', label: 'Network Camera', icon: 'NSBonjour' },
  { type: 'webcam', label: 'Local Webcam', icon: 'NSQuickLookTemplate' },
  { type: 'image', label: 'Logo / GIF Overlay', icon: 'NSColorPanel' },
  { type: 'media', label: 'Video / Audio', icon: 'NSQuickLookTemplate' },
  { type: 'text', label: 'Text Overlay', icon: 'NSFontPanel' },
  { type: 'browser', label: 'Browser Overlay', icon: 'NSNetwork' },
  { type: 'scene', label: 'Scene (Nested)', icon: 'NSListViewTemplate' },
];

export function buildNativeMenu(
  state: NativeMenuState | null,
  dispatch: (command: MenuCommand) => void,
  onQuit: () => void,
): Menu {
  const s = state ?? DEFAULT_STATE;
  const busy = s.streaming || s.recording || s.virtualcam;
  const item = (
    label: string,
    command: MenuCommand,
    extra: Partial<MenuItemConstructorOptions> & { macIconName?: string } = {},
  ): MenuItemConstructorOptions => {
    const { macIconName, ...rest } = extra;
    const icon = macIconName ? macIcon(macIconName) : undefined;
    return {
      label,
      ...(icon ? { icon } : {}),
      ...rest,
      click: () => dispatch(command),
    };
  };

  const settingsSubmenu: MenuItemConstructorOptions[] = [
    item('Stream…', { type: 'settings', tab: 'stream' }, { macIconName: 'NSNetwork' }),
    item('Video…', { type: 'settings', tab: 'video' }, { macIconName: 'NSQuickLookTemplate' }),
    item('Recording…', { type: 'settings', tab: 'recording' }, { macIconName: 'NSFolder' }),
    item('Audio…', { type: 'settings', tab: 'audio' }, { macIconName: 'NSActionTemplate' }),
    item('Appearance & Language…', { type: 'settings', tab: 'appearance' }, { macIconName: 'NSColorPanel' }),
    item('Wi-Fi Camera…', { type: 'settings', tab: 'camera' }, { macIconName: 'NSBonjour' }),
    item('Hotkeys…', { type: 'settings', tab: 'hotkeys' }, { macIconName: 'NSPreferencesGeneral' }),
  ];

  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              item('Check for Updates…', { type: 'check-updates' }, { macIconName: 'NSRefreshTemplate' }),
              { type: 'separator' as const },
              item('Settings…', { type: 'settings' }, { accelerator: 'CmdOrCtrl+,', macIconName: 'NSPreferencesGeneral' }),
              item('Audio Settings…', { type: 'settings', tab: 'audio' }, { macIconName: 'NSActionTemplate' }),
              item('Hotkeys…', { type: 'settings', tab: 'hotkeys' }, { macIconName: 'NSActionTemplate' }),
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { label: 'Quit StreamLink Live', accelerator: 'CmdOrCtrl+Q', click: onQuit },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'Settings', icon: macIcon('NSPreferencesGeneral'), submenu: settingsSubmenu },
        {
          label: 'Profiles',
          icon: macIcon('NSUserAccounts'),
          submenu: [
            item('Manage Profiles…', { type: 'profiles-manage' }, { macIconName: 'NSActionTemplate' }),
            item('Export Current Profile…', { type: 'profile-export' }, { macIconName: 'NSShareTemplate' }),
            item('Import Profile…', { type: 'profile-import' }, { macIconName: 'NSAddTemplate', enabled: !busy }),
            ...(s.profiles.length > 0
              ? [
                  { type: 'separator' as const },
                  ...s.profiles.map((profile) =>
                    item(profile.name, { type: 'profile-switch', id: profile.id }, { type: 'radio', checked: profile.active, enabled: !busy }),
                  ),
                ]
              : []),
          ],
        },
        item('Open Recordings Folder', { type: 'open-recordings' }, { enabled: s.hasFolder, macIconName: 'NSFolder' }),
        { type: 'separator' },
        { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: onQuit },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        item('Undo', { type: 'undo' }, { enabled: s.canUndo, macIconName: 'NSGoBackTemplate' }),
        item('Redo', { type: 'redo' }, { enabled: s.canRedo, macIconName: 'NSGoForwardTemplate' }),
        { type: 'separator' },
        {
          label: 'Add Source',
          icon: macIcon('NSAddTemplate'),
          submenu: SOURCE_ITEMS.map((entry) =>
            item(entry.label, { type: 'add-source', sourceType: entry.type }, { macIconName: entry.icon }),
          ),
        },
        {
          label: 'Selected Source',
          icon: macIcon('NSActionTemplate'),
          submenu: [
            item('Rename', { type: 'source-rename' }, { enabled: s.hasSource }),
            item('Settings…', { type: 'source-settings' }, { enabled: s.hasSource, macIconName: 'NSPreferencesGeneral' }),
            item('Effects…', { type: 'source-effects' }, { enabled: s.hasSource, macIconName: 'NSColorPanel' }),
            item('Transform…', { type: 'source-transform' }, { enabled: s.hasSource, macIconName: 'NSActionTemplate' }),
            { type: 'separator' },
            item('Fit to Screen', { type: 'source-fit' }, { enabled: s.hasSource && !s.sourceLocked }),
            item('Duplicate', { type: 'source-duplicate' }, { enabled: s.hasSource }),
            item(s.sourceVisible ? 'Hide' : 'Show', { type: 'source-toggle-visible' }, { enabled: s.hasSource }),
            item(s.sourceLocked ? 'Unlock' : 'Lock', { type: 'source-toggle-locked' }, { enabled: s.hasSource, macIconName: s.sourceLocked ? 'NSLockUnlockedTemplate' : 'NSLockLockedTemplate' }),
            item('Move Up', { type: 'source-move', offset: -1 }, { enabled: s.canMoveSourceUp }),
            item('Move Down', { type: 'source-move', offset: 1 }, { enabled: s.canMoveSourceDown }),
            { type: 'separator' },
            item('Remove Source', { type: 'source-remove' }, { enabled: s.hasSource, macIconName: 'NSRemoveTemplate' }),
          ],
        },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Canvas Orientation',
          submenu: [
            item('16:9 Landscape', { type: 'set-orientation', portrait: false }, { type: 'radio', checked: !s.portrait, enabled: !busy }),
            item('9:16 Portrait', { type: 'set-orientation', portrait: true }, { type: 'radio', checked: s.portrait, enabled: !busy }),
          ],
        },
        {
          label: 'Theme',
          icon: macIcon('NSColorPanel'),
          submenu: [
            item('Dark', { type: 'set-theme', theme: 'dark' }, { type: 'radio', checked: s.theme === 'dark' }),
            item('Light', { type: 'set-theme', theme: 'light' }, { type: 'radio', checked: s.theme === 'light' }),
            item('System', { type: 'set-theme', theme: 'system' }, { type: 'radio', checked: s.theme === 'system' }),
            item('Liquid Glass', { type: 'set-theme', theme: 'glass' }, { type: 'radio', checked: s.theme === 'glass' }),
          ],
        },
        {
          label: 'Language',
          icon: macIcon('NSFontPanel'),
          submenu: [
            item('English', { type: 'set-language', language: 'en' }, { type: 'radio', checked: s.language === 'en' }),
            item('ខ្មែរ', { type: 'set-language', language: 'km' }, { type: 'radio', checked: s.language === 'km' }),
            item('中文', { type: 'set-language', language: 'zh' }, { type: 'radio', checked: s.language === 'zh' }),
            item('ລາວ', { type: 'set-language', language: 'lo' }, { type: 'radio', checked: s.language === 'lo' }),
            item('Tiếng Việt', { type: 'set-language', language: 'vi' }, { type: 'radio', checked: s.language === 'vi' }),
          ],
        },
        { type: 'separator' },
        item('Studio Mode', { type: 'toggle-studio-mode' }, { type: 'checkbox', checked: s.studioMode }),
        item('Multiview (Inline)', { type: 'toggle-multiview' }, { type: 'checkbox', checked: s.multiview }),
        item('Multiview Window', { type: 'toggle-multiview-window' }, { type: 'checkbox', checked: s.multiviewWindow }),
        item('Safe Areas', { type: 'toggle-safe-areas' }, { type: 'checkbox', checked: s.safeAreas }),
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Scenes',
      submenu: [
        item('Add Scene', { type: 'scene-add' }, { macIconName: 'NSAddTemplate' }),
        item('Rename Scene', { type: 'scene-rename' }),
        item('Duplicate Scene', { type: 'scene-duplicate' }),
        item(s.sceneMuted ? 'Unmute Scene' : 'Mute Scene', { type: 'scene-toggle-mute' }),
        item('Delete Scene', { type: 'scene-delete' }, { enabled: s.canDeleteScene, macIconName: 'NSRemoveTemplate' }),
        ...(s.scenes.length > 0
          ? [
              { type: 'separator' as const },
              ...s.scenes.map((scene) =>
                item(scene.name, { type: 'scene-select', id: scene.id }, { type: 'radio', checked: scene.selected }),
              ),
            ]
          : []),
      ],
    },
    {
      label: 'Broadcast',
      submenu: [
        item(s.streaming ? 'Stop Streaming' : 'Start Streaming', { type: 'toggle-output', kind: 'stream' }, { enabled: s.streaming || s.streamArmed, macIconName: 'NSStatusAvailable' }),
        item(s.recording ? 'Stop Recording' : 'Start Recording', { type: 'toggle-output', kind: 'record' }, { enabled: s.recording || s.recordArmed, macIconName: 'NSStatusUnavailable' }),
        item('Virtual Camera', { type: 'toggle-output', kind: 'virtualcam' }, { type: 'checkbox', checked: s.virtualcam }),
        { type: 'separator' },
        {
          label: 'Audio Mixer',
          icon: macIcon('NSActionTemplate'),
          submenu: [
            item(s.sceneMuted ? 'Unmute Active Scene' : 'Mute Active Scene', { type: 'scene-toggle-mute' }),
            item(s.desktopMuted ? 'Unmute Desktop Audio' : 'Mute Desktop Audio', { type: 'toggle-channel-mute', channel: 'desktop' }),
            item(s.micMuted ? 'Unmute Microphone' : 'Mute Microphone', { type: 'toggle-channel-mute', channel: 'mic' }),
            item(s.phoneMuted ? 'Unmute Wi-Fi Camera Audio' : 'Mute Wi-Fi Camera Audio', { type: 'toggle-channel-mute', channel: 'phone' }),
            { type: 'separator' },
            item('Audio Settings…', { type: 'settings', tab: 'audio' }, { macIconName: 'NSPreferencesGeneral' }),
          ],
        },
      ],
    },
    {
      label: 'Wi-Fi Camera',
      submenu: [
        item('Copy Camera Link', { type: 'wifi-copy-link' }, { enabled: s.hasInfo, macIconName: 'NSShareTemplate' }),
        item('New Pairing Code', { type: 'wifi-new-code' }, { enabled: s.hasInfo, macIconName: 'NSRefreshTemplate' }),
        item('Trust the Certificate…', { type: 'wifi-certificate' }, { enabled: s.hasInfo, macIconName: 'NSLockLockedTemplate' }),
        { type: 'separator' },
        item('Add Network Camera…', { type: 'add-source', sourceType: 'ipcam' }, { macIconName: 'NSAddTemplate' }),
        ...(s.phones.length > 0
          ? [
              { type: 'separator' as const },
              {
                label: 'Connected Phones',
                submenu: s.phones.map((phone) =>
                  item(`Disconnect Camera ${phone.slot} (${phone.name})`, { type: 'wifi-disconnect', slot: phone.slot }),
                ),
              },
            ]
          : []),
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        item('Multiview Window', { type: 'toggle-multiview-window' }, { type: 'checkbox', checked: s.multiviewWindow }),
        ...(isMac ? [{ type: 'separator' as const }, { role: 'front' as const }] : []),
      ],
    },
    {
      label: 'Help',
      submenu: [
        item('Check for Updates…', { type: 'check-updates' }, { macIconName: 'NSRefreshTemplate' }),
        { type: 'separator' },
        item('Shortcuts and Version', { type: 'help' }, { macIconName: 'NSInfo' }),
        item('Customize Hotkeys…', { type: 'settings', tab: 'hotkeys' }, { macIconName: 'NSPreferencesGeneral' }),
      ],
    },
  ];

  if (!app.isPackaged) {
    template.push({
      label: 'Developer',
      submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }],
    });
  }

  return Menu.buildFromTemplate(template);
}
