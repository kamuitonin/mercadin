import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { Flashlight, FlashlightOff, SwitchCamera, X } from 'lucide-react';
import { useStoreSettings } from '../lib/settings';

export interface CameraScanFeedback {
  message: string;
  tone: 'success' | 'warning' | 'error';
}

interface CameraScannerModalProps {
  onScan: (code: string) => void | boolean | Promise<void | boolean>;
  onClose: () => void;
  continuous?: boolean;
  lastFeedback?: CameraScanFeedback | null;
}

interface DetectedBarcode {
  rawValue?: string;
}

interface BarcodeDetectorInstance {
  detect: (source: ImageBitmapSource) => Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
  getSupportedFormats?: () => Promise<string[]>;
}

const NATIVE_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'itf',
  'qr_code',
];

const ZXING_FORMATS = [
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.ITF,
  BarcodeFormat.QR_CODE,
];

function playScanFeedback(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 880;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.09);
      window.setTimeout(() => {
        void ctx.close().catch(() => undefined);
      }, 200);
    }
  } catch {
    // Ignore audio errors on restricted browsers
  }
  try {
    navigator.vibrate?.(60);
  } catch {
    // Ignore vibration errors
  }
}

export function CameraScannerModal({
  onScan,
  onClose,
  continuous = false,
  lastFeedback = null,
}: CameraScannerModalProps) {
  const { t } = useStoreSettings();

  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const lastScanRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const processingRef = useRef(false);
  const torchRef = useRef(false);

  const [starting, setStarting] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  const handleToggleTorch = useCallback(async () => {
    const track = trackRef.current;
    if (!track) return;
    const next = !torchRef.current;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      torchRef.current = next;
      setTorchOn(next);
    } catch {
      // Ignore torch toggle failures on unsupported tracks
    }
  }, []);

  const handleSwitchCamera = useCallback(() => {
    if (videoDevices.length <= 1) return;
    const currentIdx = videoDevices.findIndex((d) => d.deviceId === selectedDeviceId);
    const nextIdx = (currentIdx + 1) % videoDevices.length;
    setSelectedDeviceId(videoDevices[nextIdx].deviceId);
  }, [selectedDeviceId, videoDevices]);

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let controls: IScannerControls | null = null;
    let detectTimer: number | null = null;
    let activeTrack: MediaStreamTrack | null = null;

    const handleDetectedCode = async (raw: string) => {
      const code = raw.trim();
      if (!code || cancelled || processingRef.current) return;

      const now = Date.now();
      const prev = lastScanRef.current;
      if (prev.code === code && now - prev.time < 1500) return;
      if (continuous && prev.time > 0 && now - prev.time < 500) return;

      lastScanRef.current = { code, time: now };
      processingRef.current = true;
      playScanFeedback();

      try {
        const result = await onScanRef.current(code);
        if (!cancelled && (!continuous || result === false)) {
          onCloseRef.current();
        }
      } finally {
        processingRef.current = false;
      }
    };

    const startCamera = async () => {
      setStarting(true);
      setErrorMsg(null);
      setTorchSupported(false);
      setTorchOn(false);
      torchRef.current = false;

      if (!window.isSecureContext) {
        setErrorMsg(t('scanner.errorHttps'));
        setStarting(false);
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setErrorMsg(t('scanner.errorNotFound'));
        setStarting(false);
        return;
      }

      try {
        const videoConstraints: MediaTrackConstraints = selectedDeviceId
          ? {
              deviceId: { exact: selectedDeviceId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            };

        const mediaStream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });

        if (cancelled) {
          for (const tr of mediaStream.getTracks()) tr.stop();
          return;
        }

        stream = mediaStream;
        const track = mediaStream.getVideoTracks()[0] ?? null;
        activeTrack = track;
        trackRef.current = track;

        if (track) {
          const currentDeviceId = track.getSettings?.().deviceId;
          if (currentDeviceId && !selectedDeviceId) {
            setSelectedDeviceId(currentDeviceId);
          }
          const capabilities = track.getCapabilities?.() as
            | (MediaTrackCapabilities & { torch?: boolean })
            | undefined;
          setTorchSupported(Boolean(capabilities?.torch));
        }

        if (navigator.mediaDevices.enumerateDevices) {
          try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            if (!cancelled) {
              setVideoDevices(devices.filter((d) => d.kind === 'videoinput'));
            }
          } catch {
            // Ignore enumerateDevices errors
          }
        }

        const videoEl = videoRef.current;
        if (!videoEl) {
          setStarting(false);
          return;
        }

        videoEl.srcObject = mediaStream;
        await videoEl.play().catch(() => undefined);

        if (cancelled) return;
        setStarting(false);

        const DetectorCtor = (
          window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }
        ).BarcodeDetector;

        let nativeFormats: string[] = [];
        if (DetectorCtor) {
          try {
            if (typeof DetectorCtor.getSupportedFormats === 'function') {
              const supported = await DetectorCtor.getSupportedFormats();
              if (supported.includes('ean_13')) {
                nativeFormats = NATIVE_FORMATS.filter((f) => supported.includes(f));
              }
            } else {
              nativeFormats = NATIVE_FORMATS;
            }
          } catch {
            nativeFormats = [];
          }
        }

        if (cancelled) return;

        if (DetectorCtor && nativeFormats.length > 0) {
          const detector = new DetectorCtor({ formats: nativeFormats });
          const tick = async () => {
            if (cancelled) return;
            const v = videoRef.current;
            if (v && v.readyState >= 2 && !processingRef.current) {
              try {
                const barcodes = await detector.detect(v);
                if (barcodes.length > 0 && barcodes[0].rawValue) {
                  await handleDetectedCode(barcodes[0].rawValue);
                }
              } catch {
                // Ignore transient detection frame errors
              }
            }
            if (!cancelled) {
              detectTimer = window.setTimeout(() => {
                void tick();
              }, 120);
            }
          };
          detectTimer = window.setTimeout(() => {
            void tick();
          }, 120);
        } else {
          const hints = new Map<DecodeHintType, unknown>();
          hints.set(DecodeHintType.POSSIBLE_FORMATS, ZXING_FORMATS);
          hints.set(DecodeHintType.TRY_HARDER, true);
          const reader = new BrowserMultiFormatReader(hints);
          const scannerControls = await reader.decodeFromStream(
            mediaStream,
            videoEl,
            (result) => {
              if (cancelled || !result) return;
              const text = result.getText();
              if (text) {
                void handleDetectedCode(text);
              }
            },
          );
          if (cancelled) {
            scannerControls.stop();
          } else {
            controls = scannerControls;
          }
        }
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMsg(t('scanner.errorPermission'));
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMsg(t('scanner.errorNotFound'));
        } else {
          setErrorMsg(t('scanner.errorGeneric'));
        }
        setStarting(false);
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (detectTimer !== null) {
        window.clearTimeout(detectTimer);
      }
      if (controls) {
        try {
          controls.stop();
        } catch {
          // Ignore stop errors
        }
      }
      if (activeTrack && torchRef.current) {
        try {
          void activeTrack.applyConstraints({
            advanced: [{ torch: false } as MediaTrackConstraintSet],
          });
        } catch {
          // Ignore torch disable errors
        }
      }
      torchRef.current = false;
      trackRef.current = null;
      if (stream) {
        for (const tr of stream.getTracks()) {
          tr.stop();
        }
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };
  }, [continuous, selectedDeviceId, t]);

  const feedbackClass =
    lastFeedback?.tone === 'success'
      ? 'bg-emerald-600/95 text-white border-emerald-400/50'
      : lastFeedback?.tone === 'warning'
        ? 'bg-amber-500/95 text-[#181816] border-amber-300/60'
        : 'bg-red-600/95 text-white border-red-400/50';

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col bg-black/95 text-white"
      role="dialog"
      aria-modal="true"
      aria-label={t('scanner.title')}
      data-testid="camera-scanner-modal"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 bg-black/60 backdrop-blur-sm z-10 shrink-0">
        <h2 className="text-sm font-semibold tracking-tight truncate">
          {t('scanner.title')}
        </h2>
        <div className="flex items-center gap-2 shrink-0">
          {torchSupported && (
            <button
              type="button"
              onClick={() => void handleToggleTorch()}
              aria-label={torchOn ? t('scanner.torchOff') : t('scanner.torchOn')}
              title={torchOn ? t('scanner.torchOff') : t('scanner.torchOn')}
              className={`rounded-full p-2.5 transition ${
                torchOn
                  ? 'bg-amber-400 text-[#181816]'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              {torchOn ? (
                <FlashlightOff className="h-5 w-5" />
              ) : (
                <Flashlight className="h-5 w-5" />
              )}
            </button>
          )}
          {videoDevices.length > 1 && (
            <button
              type="button"
              onClick={handleSwitchCamera}
              aria-label={t('scanner.switchCamera')}
              title={t('scanner.switchCamera')}
              className="rounded-full bg-white/15 p-2.5 text-white hover:bg-white/25 transition"
            >
              <SwitchCamera className="h-5 w-5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t('scanner.close')}
            title={t('scanner.close')}
            className="rounded-full bg-white/15 p-2.5 text-white hover:bg-white/25 transition"
            data-testid="camera-scanner-close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Camera Preview Area */}
      <div className="relative flex-1 flex items-center justify-center overflow-hidden">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className="h-full w-full object-cover"
        />

        {/* Viewfinder Overlay */}
        {!errorMsg && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
            <div className="relative w-full max-w-sm aspect-[2/1] rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]">
              <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 bg-emerald-400/90 shadow-[0_0_8px_rgba(52,211,153,0.9)] animate-pulse" />
            </div>
          </div>
        )}

        {/* Loading Overlay */}
        {starting && !errorMsg && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/70">
            <p className="text-sm font-medium text-white/90">{t('scanner.starting')}</p>
          </div>
        )}

        {/* Error Overlay */}
        {errorMsg && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/90 p-6">
            <div className="max-w-sm rounded-xl border border-white/15 bg-stone-900 p-5 text-center space-y-4">
              <p className="text-sm text-white/90">{errorMsg}</p>
              <button
                type="button"
                onClick={onClose}
                className="w-full rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-[#181816] hover:bg-stone-200 transition"
              >
                {t('scanner.close')}
              </button>
            </div>
          </div>
        )}

        {/* Feedback Pill */}
        {lastFeedback && !errorMsg && (
          <div className="pointer-events-none absolute top-4 inset-x-4 flex justify-center">
            <div
              className={`rounded-full border px-4 py-2 text-xs font-semibold shadow-lg max-w-md text-center ${feedbackClass}`}
            >
              {lastFeedback.message}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Hint */}
      <div className="px-4 py-4 bg-black/70 text-center shrink-0">
        <p className="text-xs text-white/80">
          {continuous ? t('scanner.continuousHint') : t('scanner.hint')}
        </p>
      </div>
    </div>
  );
}
