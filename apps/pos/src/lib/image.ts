export const MAX_IMAGE_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_RASTER_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/avif',
]);

export interface ResizeImageOptions {
  maxDimension?: number;
  quality?: number;
  maxBytes?: number;
}

/**
 * Checks leading magic bytes for common raster image formats (PNG, JPEG, GIF, WebP, BMP).
 */
export async function hasValidRasterImageSignature(file: File): Promise<boolean> {
  if (file.size < 12) return false;
  const header = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47
  ) {
    return true;
  }
  // JPEG: FF D8 FF
  if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return true;
  }
  // GIF: GIF87a / GIF89a
  if (header[0] === 0x47 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x38) {
    return true;
  }
  // WebP: RIFF....WEBP
  if (
    header[0] === 0x52 &&
    header[1] === 0x49 &&
    header[2] === 0x46 &&
    header[3] === 0x46 &&
    header[8] === 0x57 &&
    header[9] === 0x45 &&
    header[10] === 0x42 &&
    header[11] === 0x50
  ) {
    return true;
  }
  // BMP: BM
  if (header[0] === 0x42 && header[1] === 0x4d) {
    return true;
  }
  // AVIF/HEIF: ....ftyp
  if (header[4] === 0x66 && header[5] === 0x74 && header[6] === 0x79 && header[7] === 0x70) {
    return true;
  }
  return false;
}

/**
 * Resize and compress an uploaded image file to a compact WebP/JPEG data URL
 * using an HTML canvas so product thumbnails and store logos stay lightweight (~15-35 KB)
 * inside IndexedDB / sql.js.
 */
export async function resizeImageFileToDataUrl(
  file: File,
  options: ResizeImageOptions = {},
): Promise<string> {
  const maxDimension = options.maxDimension ?? 320;
  const quality = options.quality ?? 0.78;
  const maxBytes = options.maxBytes ?? MAX_IMAGE_FILE_BYTES;

  if (file.size > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    throw new Error(`Imagem muito grande (máximo ${maxMb} MB).`);
  }

  const normalizedType = file.type.trim().toLowerCase();
  if (normalizedType && !ALLOWED_RASTER_MIME_TYPES.has(normalizedType)) {
    throw new Error('Formato de imagem não suportado. Use PNG, JPEG, WebP, GIF, BMP ou AVIF.');
  }

  const signatureOk = await hasValidRasterImageSignature(file);
  if (!signatureOk) {
    throw new Error('Arquivo de imagem inválido ou corrompido.');
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo de imagem.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Arquivo de imagem inválido ou corrompido.'));
    el.src = dataUrl;
  });

  let { width, height } = img;
  if (width > maxDimension || height > maxDimension) {
    if (width >= height) {
      height = Math.max(1, Math.round((height * maxDimension) / width));
      width = maxDimension;
    } else {
      width = Math.max(1, Math.round((width * maxDimension) / height));
      height = maxDimension;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Não foi possível inicializar o canvas para redimensionar a imagem.');
  }

  ctx.drawImage(img, 0, 0, width, height);

  // Prefer WebP for smaller size; fallback to JPEG
  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp')) {
    return webp;
  }
  return canvas.toDataURL('image/jpeg', quality);
}
