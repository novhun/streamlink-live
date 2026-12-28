import { AudioMixer } from './components/AudioMixer';
import { Canvas } from './components/Canvas';
import { ControlsPanel } from './components/ControlsPanel';
import { Dialogs } from './components/Dialogs';
import { MenuBar } from './components/MenuBar';
import { MultiviewWindow } from './components/Multiview';
import { SceneList } from './components/SceneList';
import { SourceList } from './components/SourceList';
import { StatusRow } from './components/StatusRow';
import { TelemetryBar } from './components/TelemetryBar';
import { Toasts } from './components/Toasts';
import { Toolbar } from './components/Toolbar';
import { TransitionsPanel } from './components/TransitionsPanel';
import { WifiCamCard } from './components/WifiCamCard';
import { useNativeMenu } from './hooks/useNativeMenu';
import { useShortcuts } from './hooks/useShortcuts';
import { useStudioSession } from './hooks/useStudioSession';
import { useTelemetry } from './hooks/useTelemetry';
import { useTheme } from './hooks/useTheme';
import { useWebRTC } from './hooks/useWebRTC';

export function App() {
  const { ready, generation } = useStudioSession();
  useTelemetry(ready, generation);
  useWebRTC(ready, generation);
  useShortcuts();
  useNativeMenu();
  useTheme();
  return (
    <div className="flex h-full flex-col">
      <MenuBar />
      <Toolbar />
      <StatusRow />
      <main className="flex min-h-0 flex-1 gap-2 p-2">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex min-h-0 flex-1 gap-2">
            <aside aria-label="Scenes and sources" className="flex w-64 shrink-0 flex-col gap-2">
              <SceneList />
              <SourceList />
            </aside>
            <Canvas />
          </div>
          <div className="flex h-52 shrink-0 gap-2">
            <AudioMixer />
            <TransitionsPanel />
          </div>
        </div>
        <aside aria-label="Phone camera and controls" className="flex w-72 shrink-0 flex-col gap-2 overflow-y-auto">
          <WifiCamCard />
          <ControlsPanel />
        </aside>
      </main>
      <TelemetryBar />
      <MultiviewWindow />
      <Dialogs />
      <Toasts />
    </div>
  );
}
