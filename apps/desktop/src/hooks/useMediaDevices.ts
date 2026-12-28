import { useEffect, useState } from 'react';

/** Lists devices, and asks for access first: without it, the browser hides their names. */
export function useMediaDevices(kind: 'audioinput' | 'videoinput'): MediaDeviceInfo[] {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      await window.streamlink.requestAccess(kind === 'audioinput' ? 'microphone' : 'camera');
      const found = await navigator.mediaDevices.enumerateDevices();
      // Chromium also lists "default" and "communications", which repeat a real device.
      const real = found.filter((device) => device.kind === kind && device.deviceId && !['default', 'communications'].includes(device.deviceId));
      if (active) setDevices(real);
    };
    const update = () => void refresh().catch(() => active && setDevices([]));
    update();
    navigator.mediaDevices.addEventListener('devicechange', update);
    return () => {
      active = false;
      navigator.mediaDevices.removeEventListener('devicechange', update);
    };
  }, [kind]);
  return devices;
}
