import { useEffect } from 'react';
import { openSocket } from '../lib/api';
import { audioEngine } from '../lib/audioEngine';
import { mediaManager } from '../lib/media';
import { NO_PHONE, type PhoneStats, useRuntimeStore } from '../store/useRuntimeStore';

type SignalMessage =
  | { type: 'peer-joined'; deviceName: string }
  | { type: 'peer-left' }
  | { type: 'offer'; offerId: string; sdp: string }
  | { type: 'ice'; offerId: string; candidate: RTCIceCandidateInit }
  | { type: 'camera-state'; micOn?: boolean };

const STATS_MS = 1000;
/** A phone that changes cell or locks its screen often comes back within this time. */
const GRACE_MS = 5000;

/** Receives the phone's camera over the local network. */
class PhoneReceiver {
  private socket: WebSocket | null = null;
  private peer: RTCPeerConnection | null = null;
  private offerId = '';
  private reconnectTimer = 0;
  private graceTimer = 0;
  private statsTimer = 0;
  private closed = false;
  private received = { bytes: 0, at: 0 };

  connect(): void {
    const socket = openSocket('/ws/signaling');
    this.socket = socket;
    socket.onmessage = ({ data }: MessageEvent<string>) => {
      this.receive(JSON.parse(data) as SignalMessage).catch((error: unknown) => {
        console.error('Phone signaling failed', error);
        this.send({ type: 'request-offer' });
      });
    };
    socket.onclose = () => {
      if (!this.closed) this.reconnectTimer = window.setTimeout(() => this.connect(), 1000);
    };
  }

  /** Ends the connection for good: the phone doesn't try again until the person starts it. */
  disconnect(): void {
    this.send({ type: 'disconnect' });
    this.release();
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.reconnectTimer);
    this.socket?.close();
    this.release();
  }

  private send(message: object): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private async receive(message: SignalMessage): Promise<void> {
    const { setPhone } = useRuntimeStore.getState();
    switch (message.type) {
      case 'peer-joined':
        clearTimeout(this.graceTimer);
        setPhone({ deviceName: message.deviceName, status: this.peer ? 'reconnecting' : 'connecting' });
        return;
      case 'peer-left':
        return this.lost();
      case 'camera-state':
        setPhone({ micOn: message.micOn !== false });
        return;
      case 'offer':
        return this.answer(message.offerId, message.sdp);
      case 'ice':
        if (message.offerId === this.offerId) await this.peer?.addIceCandidate(message.candidate);
    }
  }

  private async answer(offerId: string, sdp: string): Promise<void> {
    clearTimeout(this.graceTimer);
    this.closePeer();
    this.offerId = offerId;
    // Both ends are on the same network, so there is no STUN or TURN server.
    const peer = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' });
    this.peer = peer;
    const stream = new MediaStream();
    peer.ontrack = ({ track, receiver }) => {
      // Show each frame as soon as it arrives.
      receiver.jitterBufferTarget = 0;
      stream.addTrack(track);
    };
    peer.onicecandidate = ({ candidate }) => {
      if (candidate) this.send({ type: 'ice', offerId, candidate: candidate.toJSON() });
    };
    peer.onconnectionstatechange = () => {
      if (this.peer !== peer) return;
      if (peer.connectionState === 'connected') this.connected(stream);
      if (peer.connectionState === 'disconnected') useRuntimeStore.getState().setPhone({ status: 'reconnecting' });
      if (peer.connectionState === 'failed') this.lost();
    };
    await peer.setRemoteDescription({ type: 'offer', sdp });
    await peer.setLocalDescription(await peer.createAnswer());
    this.send({ type: 'answer', offerId, sdp: peer.localDescription?.sdp });
  }

  private connected(stream: MediaStream): void {
    clearTimeout(this.graceTimer);
    const { phone, setPhone } = useRuntimeStore.getState();
    setPhone({ status: 'connected', stream });
    if (phone.stream !== stream) {
      mediaManager.setPhoneStream(stream);
      audioEngine.setPhoneStream(stream);
    }
    clearInterval(this.statsTimer);
    this.received = { bytes: 0, at: 0 };
    this.statsTimer = window.setInterval(() => void this.readStats(), STATS_MS);
  }

  private async readStats(): Promise<void> {
    const peer = this.peer;
    if (!peer) return;
    const report = await peer.getStats();
    if (this.peer !== peer) return;
    let latencyMs: number | null = null;
    const stats: Omit<PhoneStats, 'latencyMs'> = { width: 0, height: 0, fps: 0, bitrateKbps: 0 };
    report.forEach((item: RTCStats & Record<string, unknown>) => {
      if (item.type === 'inbound-rtp' && item['kind'] === 'video') {
        const bytes = Number(item['bytesReceived'] ?? 0);
        const { bytes: before, at } = this.received;
        if (at) stats.bitrateKbps = Math.round(((bytes - before) * 8) / (item.timestamp - at));
        this.received = { bytes, at: item.timestamp };
        stats.width = Number(item['frameWidth'] ?? 0);
        stats.height = Number(item['frameHeight'] ?? 0);
        stats.fps = Math.round(Number(item['framesPerSecond'] ?? 0));
      }
      if (item.type === 'candidate-pair' && item['nominated'] === true && item['state'] === 'succeeded') {
        const roundTrip = item['currentRoundTripTime'];
        if (typeof roundTrip === 'number') latencyMs = Math.max(1, Math.round(roundTrip * 1000));
      }
    });
    useRuntimeStore.getState().setPhone({ stats: { ...stats, latencyMs } });
  }

  /** Holds the last picture for a moment, because the phone reconnects by itself. */
  private lost(): void {
    if (!this.peer) return this.release();
    useRuntimeStore.getState().setPhone({ status: 'reconnecting' });
    clearTimeout(this.graceTimer);
    this.graceTimer = window.setTimeout(() => this.release(), GRACE_MS);
  }

  private closePeer(): void {
    clearInterval(this.statsTimer);
    if (!this.peer) return;
    this.peer.onconnectionstatechange = null;
    this.peer.close();
    this.peer = null;
  }

  private release(): void {
    clearTimeout(this.graceTimer);
    this.closePeer();
    mediaManager.setPhoneStream(null);
    audioEngine.setPhoneStream(null);
    useRuntimeStore.getState().setPhone(NO_PHONE);
  }
}

let receiver: PhoneReceiver | null = null;

export const disconnectPhone = () => receiver?.disconnect();

/** Runs the phone connection. `generation` changes when the backend restarts. */
export function useWebRTC(ready: boolean, generation: number): void {
  useEffect(() => {
    if (!ready) return;
    const current = new PhoneReceiver();
    receiver = current;
    current.connect();
    return () => {
      current.close();
      if (receiver === current) receiver = null;
    };
  }, [ready, generation]);
}
