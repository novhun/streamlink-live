import { useEffect } from 'react';
import { openSocket } from '../lib/api';
import { outputChanged } from '../lib/outputs';
import { useRuntimeStore } from '../store/useRuntimeStore';
import type { BackendInfo, OutputKind, OutputSnapshot } from '../types';

type TelemetryMessage =
  | { type: 'info'; info: BackendInfo }
  | ({ type: 'output'; kind: OutputKind } & OutputSnapshot)
  | { type: 'telemetry'; cpu: number; encoderCpu: number; outputs: Record<OutputKind, OutputSnapshot> };

function apply(message: TelemetryMessage): void {
  const { setOutput } = useRuntimeStore.getState();
  if (message.type === 'info') {
    useRuntimeStore.setState({ info: message.info });
  } else if (message.type === 'output') {
    const { type: _type, kind, ...snapshot } = message;
    outputChanged(kind, snapshot);
  } else {
    useRuntimeStore.setState({ cpu: message.cpu, encoderCpu: message.encoderCpu });
    for (const kind of Object.keys(message.outputs) as OutputKind[]) {
      const { fps, bitrate, droppedFrames, time, speed } = message.outputs[kind];
      setOutput(kind, { fps, bitrate, droppedFrames, time, speed });
    }
  }
}

/** Keeps the backend's telemetry socket open. `generation` changes when the backend restarts. */
export function useTelemetry(ready: boolean, generation: number): void {
  useEffect(() => {
    if (!ready) return;
    let socket: WebSocket | null = null;
    let timer = 0;
    let closed = false;
    const connect = () => {
      socket = openSocket('/ws/telemetry');
      socket.onopen = () => useRuntimeStore.setState({ online: true });
      socket.onmessage = ({ data }: MessageEvent<string>) => apply(JSON.parse(data) as TelemetryMessage);
      socket.onclose = () => {
        if (closed) return;
        useRuntimeStore.setState({ online: false });
        timer = window.setTimeout(connect, 1000);
      };
    };
    connect();
    return () => {
      closed = true;
      clearTimeout(timer);
      socket?.close();
    };
  }, [ready, generation]);
}
