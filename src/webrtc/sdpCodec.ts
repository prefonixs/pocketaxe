interface CompactSignalPayload {
  t: 'o' | 'a';
  s: string;
}

const PREFIX_COMPRESSED = 'PA1:';
const PREFIX_RAW = 'PA0:';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deflateBytes(input: Uint8Array): Promise<Uint8Array> {
  const cs = new CompressionStream('deflate-raw');
  const writer = cs.writable.getWriter();
  await writer.write(toArrayBuffer(input));
  await writer.close();
  const compressed = await new Response(cs.readable).arrayBuffer();
  return new Uint8Array(compressed);
}

async function inflateBytes(input: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  await writer.write(toArrayBuffer(input));
  await writer.close();
  const decompressed = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(decompressed);
}

export async function encodeSignal(desc: RTCSessionDescriptionInit): Promise<string> {
  if ((desc.type !== 'offer' && desc.type !== 'answer') || !desc.sdp) {
    throw new Error('Invalid WebRTC session description.');
  }

  const payload: CompactSignalPayload = {
    t: desc.type === 'offer' ? 'o' : 'a',
    s: desc.sdp,
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));

  if (typeof CompressionStream === 'function') {
    const compressed = await deflateBytes(jsonBytes);
    return `${PREFIX_COMPRESSED}${bytesToBase64Url(compressed)}`;
  }

  return `${PREFIX_RAW}${bytesToBase64Url(jsonBytes)}`;
}

export async function decodeSignal(encoded: string): Promise<RTCSessionDescriptionInit> {
  const cleaned = encoded.trim().replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error('Pairing code is empty.');
  }

  let jsonBytes: Uint8Array;
  if (cleaned.startsWith(PREFIX_COMPRESSED)) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('This browser cannot decompress PA1 pairing codes.');
    }
    try {
      const rawBytes = base64UrlToBytes(cleaned.slice(PREFIX_COMPRESSED.length));
      jsonBytes = await inflateBytes(rawBytes);
    } catch {
      throw new Error('Invalid or corrupted pairing code.');
    }
  } else if (cleaned.startsWith(PREFIX_RAW)) {
    try {
      jsonBytes = base64UrlToBytes(cleaned.slice(PREFIX_RAW.length));
    } catch {
      throw new Error('Invalid or corrupted pairing code.');
    }
  } else {
    throw new Error('Unrecognized pairing code format (expected PA1: or PA0:).');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(jsonBytes));
  } catch {
    throw new Error('Pairing code payload is not valid JSON.');
  }

  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('t' in parsed) ||
    !('s' in parsed)
  ) {
    throw new Error('Pairing code payload is incomplete.');
  }

  const { t, s } = parsed as { t: unknown; s: unknown };
  if ((t !== 'o' && t !== 'a') || typeof s !== 'string' || s.length < 20) {
    throw new Error('Pairing code contains an invalid session description.');
  }

  return {
    type: t === 'o' ? 'offer' : 'answer',
    sdp: s,
  };
}
