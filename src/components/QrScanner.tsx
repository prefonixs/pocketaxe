import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';

interface QrScannerProps {
  title: string;
  onScan: (value: string) => void;
  onCancel: () => void;
}

interface DetectedBarcode {
  rawValue?: string;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<DetectedBarcode[]>;
}

type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike;

const SCAN_INTERVAL_MS = 120;

export function QrScanner({ title, onScan, onCancel }: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onScanRef = useRef(onScan);
  const [error, setError] = useState<string | null>(null);
  const [engineLabel, setEngineLabel] = useState<string>('Starting camera...');

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let intervalId: number | null = null;
    let stopped = false;
    let scanning = false;

    const stopAll = () => {
      stopped = true;
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
      if (stream) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        stream = null;
      }
    };

    const start = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Camera API unavailable. Make sure you are on HTTPS or use manual paste.');
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
      } catch (err) {
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Camera permission denied. Allow camera access or paste the code manually.'
            : 'Could not open rear camera. Use manual code paste instead.';
        setError(msg);
        return;
      }

      if (stopped) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        return;
      }

      const video = videoRef.current;
      if (!video) {
        stopAll();
        return;
      }

      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // Ignore autoplay quirk if playsInline is active
      }

      let detector: BarcodeDetectorLike | null = null;
      const MaybeDetector = (
        window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }
      ).BarcodeDetector;
      if (typeof MaybeDetector === 'function') {
        try {
          detector = new MaybeDetector({ formats: ['qr_code'] });
          setEngineLabel('Point camera at QR code (BarcodeDetector)');
        } catch {
          detector = null;
        }
      }

      if (!detector) {
        setEngineLabel('Point camera at QR code (jsQR)');
      }

      intervalId = window.setInterval(async () => {
        if (stopped || scanning) return;
        const vid = videoRef.current;
        if (!vid || vid.readyState < HTMLMediaElement.HAVE_ENOUGH_DATA) return;

        scanning = true;
        try {
          if (detector) {
            const barcodes = await detector.detect(vid);
            const raw = barcodes.find((b) => b.rawValue)?.rawValue;
            if (raw && !stopped) {
              stopAll();
              onScanRef.current(raw);
              return;
            }
          }

          const canvas = canvasRef.current;
          if (!canvas) return;
          const width = vid.videoWidth;
          const height = vid.videoHeight;
          if (width <= 0 || height <= 0) return;

          const scale = Math.min(1, 640 / width);
          const targetW = Math.max(1, Math.round(width * scale));
          const targetH = Math.max(1, Math.round(height * scale));
          canvas.width = targetW;
          canvas.height = targetH;

          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          ctx.drawImage(vid, 0, 0, targetW, targetH);
          const img = ctx.getImageData(0, 0, targetW, targetH);
          const result = jsQR(img.data, img.width, img.height, {
            inversionAttempts: 'attemptBoth',
          });
          if (result?.data && !stopped) {
            stopAll();
            onScanRef.current(result.data);
          }
        } catch {
          // Ignore single-frame detection errors
        } finally {
          scanning = false;
        }
      }, SCAN_INTERVAL_MS);
    };

    void start();

    return stopAll;
  }, []);

  return (
    <div className="scanner-wrap">
      <div className="scanner-header">
        <h3>{title}</h3>
        <button type="button" className="icon-btn" onClick={onCancel}>
          Cancel
        </button>
      </div>

      {error ? (
        <div className="scanner-error">
          <p className="error-text">{error}</p>
          <button type="button" className="secondary-btn" onClick={onCancel}>
            Back
          </button>
        </div>
      ) : (
        <>
          <div className="scanner-viewport">
            <video ref={videoRef} playsInline muted className="scanner-video" />
            <div className="scanner-reticle" aria-hidden="true" />
          </div>
          <p className="muted-text scanner-hint">{engineLabel}</p>
        </>
      )}

      <canvas ref={canvasRef} className="hidden-canvas" aria-hidden="true" />
    </div>
  );
}
