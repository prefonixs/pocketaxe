import { useEffect, useState } from 'react';
import type { NeckCalibration } from '../types/guitar';

interface CalibrationWizardProps {
  initial: NeckCalibration;
  onComplete: (calibration: NeckCalibration) => void;
  onCancel: () => void;
}

type WizardStep = 1 | 2 | 3 | 4;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function CalibrationWizard({
  initial,
  onComplete,
  onCancel,
}: CalibrationWizardProps) {
  const [step, setStep] = useState<WizardStep>(1);
  const [draft, setDraft] = useState<NeckCalibration>({ ...initial });
  const [liveBeta, setLiveBeta] = useState<number>(0);
  const [liveGamma, setLiveGamma] = useState<number>(0);
  const [hasSensor, setHasSensor] = useState<boolean>(false);

  useEffect(() => {
    const onOrientation = (e: DeviceOrientationEvent) => {
      if (e.beta !== null && e.gamma !== null) {
        setHasSensor(true);
        setLiveBeta(e.beta);
        setLiveGamma(e.gamma);
      }
    };

    window.addEventListener('deviceorientation', onOrientation);
    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
    };
  }, []);

  const liveDeltaDeg = Math.hypot(
    liveBeta - draft.neutralBeta,
    liveGamma - draft.neutralGamma,
  );

  const handleCaptureNeutral = () => {
    setDraft((prev) => ({
      ...prev,
      neutralBeta: Math.round(liveBeta * 10) / 10,
      neutralGamma: Math.round(liveGamma * 10) / 10,
    }));
    setStep(2);
  };

  const handleBarTouch = (e: React.PointerEvent<HTMLDivElement>, target: 'min' | 'max') => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const norm = clamp((e.clientX - rect.left) / Math.max(rect.width, 1), 0, 1);
    setDraft((prev) => {
      if (target === 'min') {
        return { ...prev, minTouchNorm: Math.round(norm * 1000) / 1000 };
      }
      return { ...prev, maxTouchNorm: Math.round(norm * 1000) / 1000 };
    });
  };

  const finalizeCalibration = (tiltDeg: number, tiltEnabled: boolean) => {
    let minNorm = Math.min(draft.minTouchNorm, draft.maxTouchNorm);
    let maxNorm = Math.max(draft.minTouchNorm, draft.maxTouchNorm);
    if (maxNorm - minNorm < 0.2) {
      minNorm = 0.05;
      maxNorm = 0.95;
    }

    onComplete({
      ...draft,
      minTouchNorm: minNorm,
      maxTouchNorm: maxNorm,
      maxTiltBendDeg: clamp(Math.round(tiltDeg), 10, 60),
      tiltEnabled,
    });
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Neck calibration wizard"
    >
      <div className="modal-sheet calibration-sheet">
        <div className="pairing-header">
          <div>
            <h2>Neck Calibration</h2>
            <span className="pair-status-badge">Step {step} of 4</span>
          </div>
          <button type="button" className="icon-btn" onClick={onCancel}>
            Cancel
          </button>
        </div>

        <div className="wizard-progress" aria-hidden="true">
          {[1, 2, 3, 4].map((idx) => (
            <span key={idx} className={`wizard-dot ${step >= idx ? 'is-done' : ''}`} />
          ))}
        </div>

        {step === 1 && (
          <div className="wizard-body">
            <h3>1. Neutral Rest</h3>
            <p className="muted-text">
              Hold the Neck phone in your left hand in <strong>landscape</strong> mode at your
              comfortable playing angle, then capture baseline tilt.
            </p>
            <div className="sensor-readout">
              {hasSensor ? (
                <>
                  <span>Beta: <strong>{liveBeta.toFixed(1)}°</strong></span>
                  <span>Gamma: <strong>{liveGamma.toFixed(1)}°</strong></span>
                </>
              ) : (
                <span className="muted-text">
                  Tilt sensor not detected yet (desktop or blocked). You can still continue.
                </span>
              )}
            </div>
            <button type="button" className="primary-btn full-width" onClick={handleCaptureNeutral}>
              Capture Neutral Rest
            </button>
          </div>
        )}

        {step === 2 && (
          <div className="wizard-body">
            <h3>2. Lowest Position (Nut / Fret 1)</h3>
            <p className="muted-text">
              Tap or slide on the left side where your index finger naturally reaches Fret 1.
            </p>
            <div
              className="cal-bar"
              onPointerDown={(e) => handleBarTouch(e, 'min')}
              onPointerMove={(e) => {
                if (e.buttons > 0) handleBarTouch(e, 'min');
              }}
            >
              <span className="cal-bar-label left">NUT</span>
              <span className="cal-bar-label right">BRIDGE</span>
              <div
                className="cal-marker is-min"
                style={{ left: `${draft.minTouchNorm * 100}%` }}
              >
                <span>F1</span>
              </div>
            </div>
            <p className="cal-meta">
              Captured Min: <strong>{Math.round(draft.minTouchNorm * 100)}%</strong>
            </p>
            <div className="wizard-actions">
              <button type="button" className="secondary-btn" onClick={() => setStep(1)}>
                Back
              </button>
              <button type="button" className="primary-btn" onClick={() => setStep(3)}>
                Next: Highest Fret
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="wizard-body">
            <h3>3. Highest Position (Fret 12)</h3>
            <p className="muted-text">
              Tap or slide on the right side where your hand comfortably reaches Fret 12.
            </p>
            <div
              className="cal-bar"
              onPointerDown={(e) => handleBarTouch(e, 'max')}
              onPointerMove={(e) => {
                if (e.buttons > 0) handleBarTouch(e, 'max');
              }}
            >
              <div
                className="cal-range"
                style={{
                  left: `${Math.min(draft.minTouchNorm, draft.maxTouchNorm) * 100}%`,
                  width: `${Math.abs(draft.maxTouchNorm - draft.minTouchNorm) * 100}%`,
                }}
              />
              <div
                className="cal-marker is-min"
                style={{ left: `${draft.minTouchNorm * 100}%` }}
              >
                <span>F1</span>
              </div>
              <div
                className="cal-marker is-max"
                style={{ left: `${draft.maxTouchNorm * 100}%` }}
              >
                <span>F12</span>
              </div>
            </div>
            <p className="cal-meta">
              Playable span: <strong>{Math.round(Math.min(draft.minTouchNorm, draft.maxTouchNorm) * 100)}%</strong> to{' '}
              <strong>{Math.round(Math.max(draft.minTouchNorm, draft.maxTouchNorm) * 100)}%</strong>
            </p>
            <div className="wizard-actions">
              <button type="button" className="secondary-btn" onClick={() => setStep(2)}>
                Back
              </button>
              <button type="button" className="primary-btn" onClick={() => setStep(4)}>
                Next: Tilt Bend
              </button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="wizard-body">
            <h3>4. Max Tilt / Bend (Optional)</h3>
            <p className="muted-text">
              Tilt the Neck phone upward/sideways to your preferred maximum pitch bend (+2
              semitones), or keep the default 25° threshold.
            </p>

            <label className="toggle-row">
              <input
                type="checkbox"
                checked={draft.tiltEnabled}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, tiltEnabled: e.target.checked }))
                }
              />
              <span>Enable tilt pitch bend</span>
            </label>

            <div className="sensor-readout">
              {hasSensor ? (
                <span>
                  Current tilt from neutral: <strong>{liveDeltaDeg.toFixed(1)}°</strong>
                </span>
              ) : (
                <span className="muted-text">No live tilt sensor — using default 25°.</span>
              )}
            </div>

            <div className="wizard-actions wizard-actions--stack">
              <button
                type="button"
                className="primary-btn full-width"
                disabled={!hasSensor}
                onClick={() => finalizeCalibration(liveDeltaDeg, draft.tiltEnabled)}
              >
                Capture Tilt ({hasSensor ? `${Math.round(clamp(liveDeltaDeg, 10, 60))}°` : 'N/A'}) &amp; Finish
              </button>
              <button
                type="button"
                className="secondary-btn full-width"
                onClick={() => finalizeCalibration(25, draft.tiltEnabled)}
              >
                Use Default (25°) &amp; Finish
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
