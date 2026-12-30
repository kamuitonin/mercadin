export interface ResizeImageOptions {
  maxDimension?: number;
  quality?: number;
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
