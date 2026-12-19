import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';

interface QrDisplayProps {
  value: string;
  label?: string;
}

export function QrDisplay({ value, label }: QrDisplayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !value) return;

    let cancelled = false;
    setRenderError(null);

    QRCode.toCanvas(canvas, value, {
      errorCorrectionLevel: 'L',
      margin: 2,
      width: 240,
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    }).catch((err: unknown) => {
      if (!cancelled) {
        const msg = err instanceof Error ? err.message : 'QR code too large to render.';
        setRenderError(msg);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [value]);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback for restricted clipboard contexts
      const textarea = document.createElement('textarea');
      textarea.value = value;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  }, [value]);

  return (
    <div className="qr-display">
      {label && <p className="qr-label">{label}</p>}

      {renderError ? (
        <div className="qr-error-box">
          <p className="error-text">{renderError}</p>
          <p className="muted-text">Use the Copy Code button below to paste manually.</p>
        </div>
      ) : (
        <div className="qr-frame">
          <canvas ref={canvasRef} aria-label="WebRTC pairing QR code" />
        </div>
      )}

      <div className="qr-actions">
        <button type="button" className="secondary-btn" onClick={handleCopy}>
          {copied ? 'Copied!' : 'Copy Code'}
        </button>
        <span className="qr-meta">{value.length} chars</span>
      </div>
    </div>
  );
}
