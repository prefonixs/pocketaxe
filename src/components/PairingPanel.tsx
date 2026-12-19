import { useEffect, useState } from 'react';
import type {
  ConnectionStatus,
  LatencyStats,
  PeerDiagnostics,
  Role,
} from '../types/guitar';
import { QrDisplay } from './QrDisplay';
import { QrScanner } from './QrScanner';

interface PairingPanelProps {
  role: Role;
  status: ConnectionStatus;
  latency: LatencyStats;
  diagnostics?: PeerDiagnostics;
  error: string | null;
  offerCode: string | null;
  answerCode: string | null;
  onStartOffer?: () => void;
  onAcceptAnswer?: (code: string) => void;
  onAcceptOffer?: (code: string) => void;
  onDisconnect: () => void;
  onClose?: () => void;
}

function getStatusLabel(role: Role, status: ConnectionStatus): string {
  switch (status) {
    case 'idle':
      return 'Not paired';
    case 'creating-offer':
      return 'Generating offer QR...';
    case 'awaiting-answer':
      return 'Waiting for Neck answer';
    case 'creating-answer':
      return 'Generating answer QR...';
    case 'awaiting-connect':
      return role === 'neck'
        ? 'Ready — Scan this QR on Body phone'
        : 'Connecting WebRTC...';
    case 'connected':
      return 'Connected';
    case 'disconnected':
      return 'Disconnected';
    case 'error':
      return 'Pairing error';
  }
}

export function PairingPanel({
  role,
  status,
  latency,
  diagnostics,
  error,
  offerCode,
  answerCode,
  onStartOffer,
  onAcceptAnswer,
  onAcceptOffer,
  onDisconnect,
  onClose,
}: PairingPanelProps) {
  const [scanning, setScanning] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [showSlowTip, setShowSlowTip] = useState(false);

  useEffect(() => {
    if (role === 'body' && status === 'awaiting-connect') {
      setShowSlowTip(false);
      const timer = window.setTimeout(() => {
        setShowSlowTip(true);
      }, 5000);
      return () => window.clearTimeout(timer);
    }
    setShowSlowTip(false);
  }, [role, status]);

  const handleScanned = (value: string) => {
    setScanning(false);
    if (role === 'body') {
      onAcceptAnswer?.(value);
    } else {
      onAcceptOffer?.(value);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    if (role === 'body') {
      onAcceptAnswer?.(manualCode);
    } else {
      onAcceptOffer?.(manualCode);
    }
    setManualCode('');
  };

  if (scanning) {
    return (
      <div className="pairing-panel">
        <QrScanner
          title={role === 'body' ? 'Scan Neck Answer QR' : 'Scan Body Offer QR'}
          onScan={handleScanned}
          onCancel={() => setScanning(false)}
        />
      </div>
    );
  }

  return (
    <div className="pairing-panel">
      <div className="pairing-header">
        <div>
          <h2>{role === 'body' ? 'Pair Neck Phone' : 'Pair with Body Phone'}</h2>
          <span
            className={`pair-status-badge ${status === 'connected' ? 'is-connected' : ''} ${
              status === 'error' ? 'is-error' : ''
            }`}
          >
            {getStatusLabel(role, status)}
          </span>
        </div>
        {onClose && (
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close pairing">
            Done
          </button>
        )}
      </div>

      {status === 'connected' ? (
        <div className="connected-box">
          <div className="latency-grid">
            <div className="latency-stat">
              <span className="latency-stat-label">Round Trip (RTT)</span>
              <span className="latency-stat-value">
                {latency.rttMs !== null ? `${latency.rttMs} ms` : '...'}
              </span>
            </div>
            <div className="latency-stat">
              <span className="latency-stat-label">Est. One-Way</span>
              <span className="latency-stat-value">
                {latency.oneWayMs !== null ? `~${latency.oneWayMs} ms` : '...'}
              </span>
            </div>
          </div>
          <p className="muted-text">
            Unordered low-latency WebRTC DataChannel is active. Keep both phones on the same Wi-Fi
            or Hotspot.
          </p>
          <button type="button" className="danger-btn" onClick={onDisconnect}>
            Disconnect
          </button>
        </div>
      ) : role === 'body' ? (
        <div className="pairing-steps">
          <div className="pairing-step">
            <span className="step-num">1</span>
            <div className="step-body">
              <h3>Show Offer QR on this phone</h3>
              {offerCode ? (
                <>
                  <QrDisplay
                    value={offerCode}
                    label="Scan this from the Neck phone"
                  />
                  <button type="button" className="text-btn" onClick={onStartOffer}>
                    Regenerate Offer QR
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="primary-btn full-width"
                  onClick={onStartOffer}
                  disabled={status === 'creating-offer'}
                >
                  {status === 'creating-offer' ? 'Generating...' : 'Generate Offer QR'}
                </button>
              )}
            </div>
          </div>

          {offerCode && (
            <div className="pairing-step">
              <span className="step-num">2</span>
              <div className="step-body">
                <h3>Scan Neck Answer QR</h3>
                <button
                  type="button"
                  className="primary-btn full-width"
                  onClick={() => setScanning(true)}
                  disabled={status === 'awaiting-connect'}
                >
                  {status === 'awaiting-connect'
                    ? 'Connecting...'
                    : 'Scan Neck Answer QR'}
                </button>

                <button
                  type="button"
                  className="text-btn"
                  onClick={() => setManualOpen((open) => !open)}
                >
                  {manualOpen ? 'Hide manual paste' : 'Paste Answer Code instead'}
                </button>

                {manualOpen && (
                  <form className="manual-form" onSubmit={handleManualSubmit}>
                    <textarea
                      rows={3}
                      value={manualCode}
                      onChange={(e) => setManualCode(e.target.value)}
                      placeholder="Paste PA1:... answer code from Neck phone"
                    />
                    <button type="submit" className="secondary-btn full-width">
                      Connect with Code
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="pairing-steps">
          <div className="pairing-step">
            <span className="step-num">1</span>
            <div className="step-body">
              <h3>Scan Body Offer QR</h3>
              <button
                type="button"
                className="primary-btn full-width"
                onClick={() => setScanning(true)}
                disabled={status === 'creating-answer'}
              >
                {status === 'creating-answer' ? 'Generating Answer...' : 'Scan Body Offer QR'}
              </button>

              <button
                type="button"
                className="text-btn"
                onClick={() => setManualOpen((open) => !open)}
              >
                {manualOpen ? 'Hide manual paste' : 'Paste Offer Code instead'}
              </button>

              {manualOpen && (
                <form className="manual-form" onSubmit={handleManualSubmit}>
                  <textarea
                    rows={3}
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    placeholder="Paste PA1:... offer code from Body phone"
                  />
                  <button type="submit" className="secondary-btn full-width">
                    Generate Answer Code
                  </button>
                </form>
              )}
            </div>
          </div>

          {answerCode && (
            <div className="pairing-step">
              <span className="step-num">2</span>
              <div className="step-body">
                <h3>Show Answer QR to Body phone</h3>
                <QrDisplay
                  value={answerCode}
                  label="Now tap 'Scan Neck Answer QR' on the Body phone"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {status !== 'idle' && status !== 'connected' && diagnostics && (
        <div className="diag-line">
          ICE: <strong>{diagnostics.iceState}</strong> · Candidates:{' '}
          <strong>{diagnostics.candidateSummary}</strong>
        </div>
      )}

      {showSlowTip && (
        <div className="pairing-tip">
          <strong>Still connecting?</strong> Turn off any VPN (e.g. Opera VPN), ensure both phones
          are on the same Wi-Fi without client isolation, or connect both to a Phone Hotspot.
        </div>
      )}

      {error && <p className="error-text pairing-error">{error}</p>}
    </div>
  );
}
