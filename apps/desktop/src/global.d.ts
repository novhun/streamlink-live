import type { DesktopBridge } from '../electron/shared';

declare global {
  interface Window {
    streamlink: DesktopBridge;
    startLoopback?: () => Promise<void>;
  }
}
