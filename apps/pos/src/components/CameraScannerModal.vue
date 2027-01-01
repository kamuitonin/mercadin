<script lang="ts">
export interface CameraScanFeedback {
  message: string;
  tone: 'success' | 'warning' | 'error';
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { Flashlight, FlashlightOff, SwitchCamera, X } from 'lucide-vue-next';
import { useStoreSettings } from '../composables/useStoreSettings';

const props = withDefaults(
  defineProps<{
    onScan?: (code: string) => void | boolean | Promise<void | boolean>;
    continuous?: boolean;
    lastFeedback?: CameraScanFeedback | null;
  }>(),
  {
    onScan: undefined,
    continuous: false,
    lastFeedback: null,
  },
);

const emit = defineEmits<{
  scan: [code: string];
  close: [];
}>();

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

const { t } = useStoreSettings();

const videoRef = ref<HTMLVideoElement | null>(null);
const starting = ref(true);
const errorMsg = ref<string | null>(null);
const torchSupported = ref(false);
const torchOn = ref(false);
const videoDevices = ref<MediaDeviceInfo[]>([]);
const selectedDeviceId = ref<string | null>(null);

let trackRef: MediaStreamTrack | null = null;
let lastScan = { code: '', time: 0 };
let processing = false;
let torchState = false;
let cleanupActiveCamera: (() => void) | null = null;
let skipNextDeviceWatch = false;

const feedbackClass = computed(() => {
  if (props.lastFeedback?.tone === 'success') {
    return 'bg-emerald-600/95 text-white border-emerald-400/50';
  }
  if (props.lastFeedback?.tone === 'warning') {
    return 'bg-amber-500/95 text-[#181816] border-amber-300/60';
  }
  return 'bg-red-600/95 text-white border-red-400/50';
});

const handleKey = (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    e.stopPropagation();
    emit('close');
  }
};

const handleToggleTorch = async () => {
  if (!trackRef) return;
  const next = !torchState;
  try {
    await trackRef.applyConstraints({
      advanced: [{ torch: next } as MediaTrackConstraintSet],
    });
    torchState = next;
    torchOn.value = next;
  } catch {
    // Ignore torch toggle failures on unsupported tracks
  }
};

const handleSwitchCamera = () => {
  if (videoDevices.value.length <= 1) return;
  const currentIdx = videoDevices.value.findIndex(
    (d) => d.deviceId === selectedDeviceId.value,
  );
  const nextIdx = (currentIdx + 1) % videoDevices.value.length;
  selectedDeviceId.value = videoDevices.value[nextIdx].deviceId;
};

const startCameraSession = () => {
  if (cleanupActiveCamera) {
    cleanupActiveCamera();
    cleanupActiveCamera = null;
  }

  let cancelled = false;
  let stream: MediaStream | null = null;
  let controls: IScannerControls | null = null;
  let detectTimer: number | null = null;
  let activeTrack: MediaStreamTrack | null = null;

  const handleDetectedCode = async (raw: string) => {
    const code = raw.trim();
    if (!code || code.length > 500 || cancelled || processing) return;

    const now = Date.now();
    if (lastScan.code === code && now - lastScan.time < 1500) return;
    if (props.continuous && lastScan.time > 0 && now - lastScan.time < 500) return;

    lastScan = { code, time: now };
    processing = true;
    playScanFeedback();

    try {
      emit('scan', code);
      const result = props.onScan ? await props.onScan(code) : undefined;
      if (!cancelled && (!props.continuous || result === false)) {
        emit('close');
      }
    } finally {
      processing = false;
    }
  };

  const run = async () => {
    starting.value = true;
    errorMsg.value = null;
    torchSupported.value = false;
    torchOn.value = false;
    torchState = false;

    if (!window.isSecureContext) {
      errorMsg.value = t('scanner.errorHttps');
      starting.value = false;
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      errorMsg.value = t('scanner.errorNotFound');
      starting.value = false;
      return;
    }

    try {
      const videoConstraints: MediaTrackConstraints = selectedDeviceId.value
        ? {
            deviceId: { exact: selectedDeviceId.value },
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
      trackRef = track;

      if (track) {
        const currentDeviceId = track.getSettings?.().deviceId;
        if (currentDeviceId && !selectedDeviceId.value) {
          skipNextDeviceWatch = true;
          selectedDeviceId.value = currentDeviceId;
        }
        const capabilities = track.getCapabilities?.() as
          | (MediaTrackCapabilities & { torch?: boolean })
          | undefined;
        torchSupported.value = Boolean(capabilities?.torch);
      }

      if (navigator.mediaDevices.enumerateDevices) {
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          if (!cancelled) {
            videoDevices.value = devices.filter((d) => d.kind === 'videoinput');
          }
        } catch {
          // Ignore enumerateDevices errors
        }
      }

      const videoEl = videoRef.value;
      if (!videoEl) {
        starting.value = false;
        return;
      }

      videoEl.srcObject = mediaStream;
      await videoEl.play().catch(() => undefined);

      if (cancelled) return;
      starting.value = false;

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
          const v = videoRef.value;
          if (v && v.readyState >= 2 && !processing) {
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
        errorMsg.value = t('scanner.errorPermission');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        errorMsg.value = t('scanner.errorNotFound');
      } else {
        errorMsg.value = t('scanner.errorGeneric');
      }
      starting.value = false;
    }
  };

  void run();

  cleanupActiveCamera = () => {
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
    if (activeTrack && torchState) {
      try {
        void activeTrack.applyConstraints({
          advanced: [{ torch: false } as MediaTrackConstraintSet],
        });
      } catch {
        // Ignore torch disable errors
      }
    }
    torchState = false;
    trackRef = null;
    if (stream) {
      for (const tr of stream.getTracks()) {
        tr.stop();
      }
    }
    if (videoRef.value) {
      videoRef.value.srcObject = null;
    }
  };
};

watch(selectedDeviceId, () => {
  if (skipNextDeviceWatch) {
    skipNextDeviceWatch = false;
    return;
  }
  startCameraSession();
});

onMounted(() => {
  window.addEventListener('keydown', handleKey);
  startCameraSession();
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKey);
  if (cleanupActiveCamera) {
    cleanupActiveCamera();
    cleanupActiveCamera = null;
  }
});
</script>

<template>
  <div
    class="fixed inset-0 z-[70] flex flex-col bg-black/95 text-white"
    role="dialog"
    aria-modal="true"
    :aria-label="t('scanner.title')"
    data-testid="camera-scanner-modal"
  >
    <!-- Top Bar -->
    <div class="z-10 flex shrink-0 items-center justify-between gap-3 bg-black/60 px-4 py-3 backdrop-blur-sm">
      <h2 class="truncate text-sm font-semibold tracking-tight">
        {{ t('scanner.title') }}
      </h2>
      <div class="flex shrink-0 items-center gap-2">
        <button
          v-if="torchSupported"
          type="button"
          :aria-label="torchOn ? t('scanner.torchOff') : t('scanner.torchOn')"
          :title="torchOn ? t('scanner.torchOff') : t('scanner.torchOn')"
          class="rounded-full p-2.5 transition"
          :class="
            torchOn
              ? 'bg-amber-400 text-[#181816]'
              : 'bg-white/15 text-white hover:bg-white/25'
          "
          @click="handleToggleTorch"
        >
          <FlashlightOff v-if="torchOn" class="h-5 w-5" />
          <Flashlight v-else class="h-5 w-5" />
        </button>
        <button
          v-if="videoDevices.length > 1"
          type="button"
          :aria-label="t('scanner.switchCamera')"
          :title="t('scanner.switchCamera')"
          class="rounded-full bg-white/15 p-2.5 text-white transition hover:bg-white/25"
          @click="handleSwitchCamera"
        >
          <SwitchCamera class="h-5 w-5" />
        </button>
        <button
          type="button"
          :aria-label="t('scanner.close')"
          :title="t('scanner.close')"
          class="rounded-full bg-white/15 p-2.5 text-white transition hover:bg-white/25"
          data-testid="camera-scanner-close"
          @click="emit('close')"
        >
          <X class="h-5 w-5" />
        </button>
      </div>
    </div>

    <!-- Camera Preview Area -->
    <div class="relative flex flex-1 items-center justify-center overflow-hidden">
      <video
        ref="videoRef"
        playsinline
        muted
        autoplay
        class="h-full w-full object-cover"
      />

      <!-- Viewfinder Overlay -->
      <div
        v-if="!errorMsg"
        class="pointer-events-none absolute inset-0 flex items-center justify-center p-6"
      >
        <div class="relative aspect-[2/1] w-full max-w-sm rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]">
          <div class="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 animate-pulse bg-emerald-400/90 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
        </div>
      </div>

      <!-- Loading Overlay -->
      <div
        v-if="starting && !errorMsg"
        class="absolute inset-0 flex items-center justify-center bg-black/70"
      >
        <p class="text-sm font-medium text-white/90">{{ t('scanner.starting') }}</p>
      </div>

      <!-- Error Overlay -->
      <div
        v-if="errorMsg"
        class="absolute inset-0 flex items-center justify-center bg-black/90 p-6"
      >
        <div class="max-w-sm space-y-4 rounded-xl border border-white/15 bg-stone-900 p-5 text-center">
          <p class="text-sm text-white/90">{{ errorMsg }}</p>
          <button
            type="button"
            class="w-full rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-[#181816] transition hover:bg-stone-200"
            @click="emit('close')"
          >
            {{ t('scanner.close') }}
          </button>
        </div>
      </div>

      <!-- Feedback Pill -->
      <div
        v-if="lastFeedback && !errorMsg"
        class="pointer-events-none absolute inset-x-4 top-4 flex justify-center"
      >
        <div
          class="max-w-md rounded-full border px-4 py-2 text-center text-xs font-semibold shadow-lg"
          :class="feedbackClass"
        >
          {{ lastFeedback.message }}
        </div>
      </div>
    </div>

    <!-- Bottom Hint -->
    <div class="shrink-0 bg-black/70 px-4 py-4 text-center">
      <p class="text-xs text-white/80">
        {{ continuous ? t('scanner.continuousHint') : t('scanner.hint') }}
      </p>
    </div>
  </div>
</template>
