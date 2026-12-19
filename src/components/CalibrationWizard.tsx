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

export function shortestSignedAngle(fromDeg: number, toDeg: number): number {
  return ((toDeg - fromDeg + 540) % 360) - 180;
}

export function CalibrationWizard({
  initial,
  onComplete,
  onCancel,
}: CalibrationWizardProps) {
  const [step, setStep] = useState<WizardStep>(1);
  const [draft, setDraft] = useState<NeckCalibration>({ ...initial });
  const [liveAlpha, setLiveAlpha] = useState<number>(0);
  const [liveBeta, setLiveBeta] = useState<number>(0);
  const [liveGamma, setLiveGamma] = useState<number>(0);
  const [hasSensor, setHasSensor] = useState<boolean>(false);

  useEffect(() => {
    const onOrientation = (e: DeviceOrientationEvent) => {
      if (e.alpha !== null || e.beta !== null || e.gamma !== null) {
        setHasSensor(true);
      }
      if (e.alpha !== null) setLiveAlpha(e.alpha);
      if (e.beta !== null) setLiveBeta(e.beta);
      if (e.gamma !== null) setLiveGamma(e.gamma);
    };

    window.addEventListener('deviceorientation', onOrientation);
    return () => {
      window.removeEventListener('deviceorientation', onOrientation);
    };
  }, []);

  const yawDeltaDeg = shortestSignedAngle(draft.leftAlpha, liveAlpha);
  const arc3dDeg = Math.hypot(
    yawDeltaDeg,
    liveBeta - draft.neutralBeta,
    liveGamma - draft.neutralGamma,
  );
  const liveTiltDeltaDeg = Math.hypot(
    liveBeta - draft.neutralBeta,
    liveGamma - draft.neutralGamma,
  );

  const handleCaptureLeft = () => {
    setDraft((prev) => ({
      ...prev,
      leftAlpha: Math.round(liveAlpha * 10) / 10,
      neutralBeta: Math.round(liveBeta * 10) / 10,
      neutralGamma: Math.round(liveGamma * 10) / 10,
    }));
    setStep(2);
  };

  const handleCaptureRight = (useDefaultArc: boolean) => {
    if (useDefaultArc || arc3dDeg < 6) {
      setDraft((prev) => ({
        ...prev,
        rightAlpha: (prev.leftAlpha - 45 + 360) % 360,
        rightBeta: prev.neutralBeta,
        rightGamma: prev.neutralGamma,
      }));
    } else {
      setDraft((prev) => ({
        ...prev,
        rightAlpha: Math.round(liveAlpha * 10) / 10,
        rightBeta: Math.round(liveBeta * 10) / 10,
        rightGamma: Math.round(liveGamma * 10) / 10,
      }));
    }
    setStep(3);
  };

  const handleBarTouch = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const norm = clamp((e.clientX - rect.left) / Math.max(rect.width, 1), 0, 1);
    setDraft((prev) => {
      const distMin = Math.abs(norm - prev.minTouchNorm);
      const distMax = Math.abs(norm - prev.maxTouchNorm);
      if (distMin <= distMax) {
        return { ...prev, minTouchNorm: Math.round(norm * 1000) / 1000 };
      }
      return { ...prev, maxTouchNorm: Math.round(norm * 1000) / 1000 };
    });
  };

  const finalizeCalibration = (tiltDeg: number, tiltEnabled: boolean) => {
    let minNorm = Math.min(draft.minTouchNorm, draft.maxTouchNorm);
    let maxNorm = Math.max(draft.minTouchNorm, draft.maxTouchNorm);
    if (maxNorm - minNorm < 0.35) {
      minNorm = 0.02;
      maxNorm = 0.98;
    }

    onComplete({
      ...draft,
      minTouchNorm: minNorm,
      maxTouchNorm: maxNorm,
      maxTiltBendDeg: clamp(Math.round(tiltDeg), 10, 60),
      tiltEnabled,
      fretCount: 15,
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
            <h3>1. Far Position (Frets 6–1 / Nut)</h3>
            <p className="muted-text">
              Hold the Neck phone in your left hand in <strong>landscape</strong> at your farthest
              comfortable reach (like reaching the nut of a real guitar neck).
            </p>
            <div className="sensor-readout">
              {hasSensor ? (
                <>
                  <span>α: <strong>{liveAlpha.toFixed(1)}°</strong></span>
                  <span>β: <strong>{liveBeta.toFixed(1)}°</strong></span>
                  <span>γ: <strong>{liveGamma.toFixed(1)}°</strong></span>
                </>
              ) : (
                <span className="muted-text">
                  Orientation sensor not detected (desktop). You can still continue and use ◀ / ▶ buttons.
                </span>
              )}
            </div>
            <button type="button" className="primary-btn full-width" onClick={handleCaptureLeft}>
              Capture Far Position (6–1)
            </button>
          </div>
        )}

        {step === 2 && (
          <div className="wizard-body">
            <h3>2. Near Body Position (Frets 15–10)</h3>
            <p className="muted-text">
              Move the Neck phone along your natural playing arc closer to the Body phone. We track
              your <strong>3D orientation angle</strong> (zero drift) between both positions.
            </p>

            <label className="toggle-row">
              <input
                type="checkbox"
                checked={draft.motionSlideEnabled}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, motionSlideEnabled: e.target.checked }))
                }
              />
              <span>Enable 3D arm-arc fret sliding</span>
            </label>

            <div className="sensor-readout">
              {hasSensor ? (
                <span>
                  3D angle arc from far: <strong>{arc3dDeg.toFixed(1)}°</strong>
                </span>
              ) : (
                <span className="muted-text">No live orientation sensor — default 45° arc ready.</span>
              )}
            </div>

            <div className="wizard-actions wizard-actions--stack">
              <button
                type="button"
                className="primary-btn full-width"
                disabled={!hasSensor}
                onClick={() => handleCaptureRight(false)}
              >
                Capture Near Body ({hasSensor ? `${arc3dDeg.toFixed(0)}° arc` : 'N/A'})
              </button>
              <button
                type="button"
                className="secondary-btn full-width"
                onClick={() => handleCaptureRight(true)}
              >
                Use Default 45° Arc
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="wizard-body">
            <h3>3. Playable Touch Span (Optional)</h3>
            <p className="muted-text">
              By default all 6 visible frets use the full screen width. Drag either marker if you
              want to shrink the horizontal touch zone to avoid bezel edges.
            </p>
            <div
              className="cal-bar"
              onPointerDown={handleBarTouch}
              onPointerMove={(e) => {
                if (e.buttons > 0) handleBarTouch(e);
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
                <span>L</span>
              </div>
              <div
                className="cal-marker is-max"
                style={{ left: `${draft.maxTouchNorm * 100}%` }}
              >
                <span>R</span>
              </div>
            </div>
            <p className="cal-meta">
              Span: <strong>{Math.round(Math.min(draft.minTouchNorm, draft.maxTouchNorm) * 100)}%</strong> –{' '}
              <strong>{Math.round(Math.max(draft.minTouchNorm, draft.maxTouchNorm) * 100)}%</strong>
            </p>
            <div className="wizard-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setDraft((prev) => ({ ...prev, minTouchNorm: 0.02, maxTouchNorm: 0.98 }))}
              >
                Full Width
              </button>
              <button type="button" className="primary-btn" onClick={() => setStep(4)}>
                Next: Tilt Bend
              </button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="wizard-body">
            <h3>4. Max Tilt / Pitch Bend (Optional)</h3>
            <p className="muted-text">
              Tilt the Neck phone up to set your maximum pitch bend (+2 semitones), or keep the
              default 25° threshold.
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
                  Current tilt from rest: <strong>{liveTiltDeltaDeg.toFixed(1)}°</strong>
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
                onClick={() => finalizeCalibration(liveTiltDeltaDeg, draft.tiltEnabled)}
              >
                Capture Tilt ({hasSensor ? `${Math.round(clamp(liveTiltDeltaDeg, 10, 60))}°` : 'N/A'}) &amp; Finish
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
