import { computePairId } from '../storage/calibrationStorage';
import type {
  ConnectionStatus,
  DataChannelMessage,
  GuitarStatePacket,
  LatencyStats,
  PeerDiagnostics,
  Role,
} from '../types/guitar';
import { decodeSignal, encodeSignal } from './sdpCodec';

export interface PeerCallbacks {
  localDeviceId: string;
  role: Role;
  onStatusChange: (status: ConnectionStatus) => void;
  onStatePacket: (packet: GuitarStatePacket) => void;
  onLatencyChange: (stats: LatencyStats) => void;
  onPeerIdentified?: (pairId: string) => void;
  onDiagnosticsChange?: (diag: PeerDiagnostics) => void;
  onError: (message: string) => void;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];
const PING_INTERVAL_MS = 1000;
const FIRST_CANDIDATE_WAIT_MS = 1800;
const MAX_GATHER_WAIT_MS = 3000;

interface CandidateCounts {
  host: number;
  srflx: number;
  relay: number;
}

function summarizeCandidates(counts: CandidateCounts): string {
  const parts: string[] = [];
  if (counts.host > 0) parts.push(`${counts.host} host`);
  if (counts.srflx > 0) parts.push(`${counts.srflx} srflx`);
  if (counts.relay > 0) parts.push(`${counts.relay} relay`);
  return parts.length > 0 ? parts.join(', ') : 'none yet';
}

function waitForIceGathering(
  pc: RTCPeerConnection,
  onUpdate: (counts: CandidateCounts) => void,
): Promise<CandidateCounts> {
  const counts: CandidateCounts = { host: 0, srflx: 0, relay: 0 };

  if (pc.iceGatheringState === 'complete') {
    return Promise.resolve(counts);
  }

  return new Promise<CandidateCounts>((resolve) => {
    let settled = false;
    let firstCandidateTimer: number | null = null;
    let maxTimer: number | null = null;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      pc.removeEventListener('icegatheringstatechange', onStateChange);
      pc.removeEventListener('icecandidate', onCandidate);
      if (firstCandidateTimer !== null) {
        window.clearTimeout(firstCandidateTimer);
      }
      if (maxTimer !== null) {
        window.clearTimeout(maxTimer);
      }
      resolve(counts);
    };

    const onStateChange = () => {
      if (pc.iceGatheringState === 'complete') {
        cleanup();
      }
    };

    const onCandidate = (event: RTCPeerConnectionIceEvent) => {
      if (!event.candidate) {
        cleanup();
        return;
      }

      const type = event.candidate.type;
      if (type === 'host') counts.host += 1;
      else if (type === 'srflx') counts.srflx += 1;
      else if (type === 'relay') counts.relay += 1;
      onUpdate({ ...counts });

      if (firstCandidateTimer === null) {
        firstCandidateTimer = window.setTimeout(cleanup, FIRST_CANDIDATE_WAIT_MS);
      }
    };

    maxTimer = window.setTimeout(cleanup, MAX_GATHER_WAIT_MS);
    pc.addEventListener('icegatheringstatechange', onStateChange);
    pc.addEventListener('icecandidate', onCandidate);
  });
}

export class PeerManager {
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private callbacks: PeerCallbacks;
  private pingTimer: number | null = null;
  private nextPingId = 1;
  private status: ConnectionStatus = 'idle';
  private diagnostics: PeerDiagnostics = {
    iceState: 'new',
    candidateSummary: 'none yet',
  };

  constructor(callbacks: PeerCallbacks) {
    this.callbacks = callbacks;
  }

  public getStatus(): ConnectionStatus {
    return this.status;
  }

  public async createOffer(): Promise<string> {
    this.teardown();
    this.setDiagnostics({ iceState: 'gathering', candidateSummary: 'none yet' });
    this.setStatus('creating-offer');

    try {
      const pc = this.createPeerConnection();
      const channel = pc.createDataChannel('pocketaxe', {
        ordered: false,
        maxRetransmits: 0,
      });
      this.attachDataChannel(channel);

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const counts = await waitForIceGathering(pc, (c) => {
        this.setDiagnostics({
          iceState: pc.iceConnectionState,
          candidateSummary: summarizeCandidates(c),
        });
      });

      this.setDiagnostics({
        iceState: pc.iceConnectionState,
        candidateSummary: summarizeCandidates(counts),
      });

      if (!pc.localDescription) {
        throw new Error('Could not generate local WebRTC offer.');
      }

      const encoded = await encodeSignal(pc.localDescription);
      this.setStatus('awaiting-answer');
      return encoded;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create pairing offer.';
      this.reportError(message);
      throw err;
    }
  }

  public async acceptAnswer(encodedAnswer: string): Promise<void> {
    const pc = this.pc;
    if (!pc) {
      const msg = 'Generate an offer QR first before scanning an answer.';
      this.reportError(msg);
      throw new Error(msg);
    }

    try {
      const answer = await decodeSignal(encodedAnswer);
      if (answer.type !== 'answer') {
        throw new Error('Expected an answer code from the Neck phone.');
      }
      this.setStatus('awaiting-connect');
      await pc.setRemoteDescription(answer);
      this.setDiagnostics({
        ...this.diagnostics,
        iceState: pc.iceConnectionState,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to apply answer code.';
      this.callbacks.onError(message);
      this.setStatus('awaiting-answer');
      throw err;
    }
  }

  public async acceptOfferAndCreateAnswer(encodedOffer: string): Promise<string> {
    this.teardown();
    this.setDiagnostics({ iceState: 'gathering', candidateSummary: 'none yet' });
    this.setStatus('creating-answer');

    try {
      const offer = await decodeSignal(encodedOffer);
      if (offer.type !== 'offer') {
        throw new Error('Expected an offer code from the Body phone.');
      }

      const pc = this.createPeerConnection();
      pc.ondatachannel = (event) => {
        this.attachDataChannel(event.channel);
      };

      await pc.setRemoteDescription(offer);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      const counts = await waitForIceGathering(pc, (c) => {
        this.setDiagnostics({
          iceState: pc.iceConnectionState,
          candidateSummary: summarizeCandidates(c),
        });
      });

      this.setDiagnostics({
        iceState: pc.iceConnectionState,
        candidateSummary: summarizeCandidates(counts),
      });

      if (!pc.localDescription) {
        throw new Error('Could not generate local WebRTC answer.');
      }

      const encoded = await encodeSignal(pc.localDescription);
      this.setStatus('awaiting-connect');
      return encoded;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to process offer code.';
      this.reportError(message);
      throw err;
    }
  }

  public sendState(packet: GuitarStatePacket): boolean {
    if (!this.dc || this.dc.readyState !== 'open') {
      return false;
    }
    const msg: DataChannelMessage = { kind: 'state', payload: packet };
    try {
      this.dc.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  public disconnect(): void {
    this.teardown();
    this.callbacks.onLatencyChange({ rttMs: null, oneWayMs: null, lastPongAt: null });
    this.setDiagnostics({ iceState: 'new', candidateSummary: 'none yet' });
    this.setStatus('idle');
  }

  public dispose(): void {
    this.teardown();
  }

  private createPeerConnection(): RTCPeerConnection {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

    pc.oniceconnectionstatechange = () => {
      this.setDiagnostics({
        ...this.diagnostics,
        iceState: pc.iceConnectionState,
      });

      if (pc.iceConnectionState === 'failed') {
        this.stopPingLoop();
        this.callbacks.onLatencyChange({ rttMs: null, oneWayMs: null, lastPongAt: null });
        this.reportError(
          'ICE connection failed. Disable any VPN, avoid Wi-Fi client isolation, or connect both phones to a Hotspot.',
        );
      }
    };

    pc.onconnectionstatechange = () => {
      switch (pc.connectionState) {
        case 'connected':
          if (this.dc?.readyState === 'open') {
            this.setStatus('connected');
          }
          break;
        case 'disconnected':
        case 'closed':
          if (this.status === 'connected') {
            this.stopPingLoop();
            this.callbacks.onLatencyChange({ rttMs: null, oneWayMs: null, lastPongAt: null });
            this.setStatus('disconnected');
          }
          break;
        case 'failed':
          this.stopPingLoop();
          this.callbacks.onLatencyChange({ rttMs: null, oneWayMs: null, lastPongAt: null });
          this.reportError(
            'WebRTC connection failed. Disable any VPN or connect both phones to the same Hotspot.',
          );
          break;
        default:
          break;
      }
    };

    this.pc = pc;
    return pc;
  }

  private attachDataChannel(channel: RTCDataChannel): void {
    this.dc = channel;

    channel.onopen = () => {
      this.setStatus('connected');
      this.sendHello();
      this.startPingLoop();
      this.sendPing();
    };

    channel.onclose = () => {
      this.stopPingLoop();
      this.callbacks.onLatencyChange({ rttMs: null, oneWayMs: null, lastPongAt: null });
      if (this.status === 'connected') {
        this.setStatus('disconnected');
      }
    };

    channel.onerror = () => {
      this.callbacks.onError('DataChannel error occurred.');
    };

    channel.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      let parsed: DataChannelMessage;
      try {
        parsed = JSON.parse(event.data) as DataChannelMessage;
      } catch {
        return;
      }

      if (parsed.kind === 'hello') {
        const pairId = computePairId(this.callbacks.localDeviceId, parsed.deviceId);
        this.callbacks.onPeerIdentified?.(pairId);
      } else if (parsed.kind === 'state') {
        this.callbacks.onStatePacket(parsed.payload);
      } else if (parsed.kind === 'ping') {
        if (channel.readyState === 'open') {
          const pong: DataChannelMessage = {
            kind: 'pong',
            id: parsed.id,
            sentAt: parsed.sentAt,
          };
          try {
            channel.send(JSON.stringify(pong));
          } catch {
            // Ignore transient send failures
          }
        }
      } else if (parsed.kind === 'pong') {
        const now = performance.now();
        const rttMs = Math.max(0, Math.round(now - parsed.sentAt));
        const oneWayMs = Math.max(1, Math.round(rttMs / 2));
        this.callbacks.onLatencyChange({
          rttMs,
          oneWayMs,
          lastPongAt: Date.now(),
        });
      }
    };
  }

  private sendHello(): void {
    if (!this.dc || this.dc.readyState !== 'open') return;
    const hello: DataChannelMessage = {
      kind: 'hello',
      deviceId: this.callbacks.localDeviceId,
      role: this.callbacks.role,
    };
    try {
      this.dc.send(JSON.stringify(hello));
    } catch {
      // Ignore transient send failures
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(() => {
      this.sendPing();
    }, PING_INTERVAL_MS);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private sendPing(): void {
    if (!this.dc || this.dc.readyState !== 'open') return;
    const ping: DataChannelMessage = {
      kind: 'ping',
      id: this.nextPingId++,
      sentAt: performance.now(),
    };
    try {
      this.dc.send(JSON.stringify(ping));
    } catch {
      // Ignore transient send failures
    }
  }

  private setDiagnostics(diag: PeerDiagnostics): void {
    this.diagnostics = diag;
    this.callbacks.onDiagnosticsChange?.(diag);
  }

  private setStatus(status: ConnectionStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.callbacks.onStatusChange(status);
  }

  private reportError(message: string): void {
    this.callbacks.onError(message);
    this.setStatus('error');
  }

  private teardown(): void {
    this.stopPingLoop();

    if (this.dc) {
      try {
        this.dc.onopen = null;
        this.dc.onclose = null;
        this.dc.onerror = null;
        this.dc.onmessage = null;
        this.dc.close();
      } catch {
        // Ignore
      }
      this.dc = null;
    }

    if (this.pc) {
      try {
        this.pc.oniceconnectionstatechange = null;
        this.pc.onconnectionstatechange = null;
        this.pc.ondatachannel = null;
        this.pc.close();
      } catch {
        // Ignore
      }
      this.pc = null;
    }
  }
}
