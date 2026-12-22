const loadImage = (file: File | Blob) =>
  new Promise<{ img: HTMLImageElement; revoke: () => void }>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, revoke: () => URL.revokeObjectURL(url) });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Не удалось открыть картинку'));
    };
    img.src = url;
  });

// Целевой размер фото в чате: заметно меньше оригинала, но без видимой потери качества
const PHOTO_TARGET_BYTES = 650 * 1024;
const dataUrlBytes = (u: string) => Math.round((u.length - u.indexOf(',') - 1) * 0.75);

/**
 * Сжимает картинку: уменьшает до maxSide по большей стороне, кодирует в WebP (или JPEG, если WebP
 * не умеет браузер) и подбирает качество так, чтобы вес был около 650 КБ. Мелкие файлы не раздувает.
 */
export async function compressImage(file: File, maxSide: number, quality = 0.86): Promise<{ dataUrl: string; w: number; h: number }> {
  const { img, revoke } = await loadImage(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    let q = quality;
    let out = canvas.toDataURL('image/webp', q);
    // Safari не кодирует WebP и молча отдаёт PNG — тогда берём JPEG
    const mime = out.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';
    if (mime === 'image/jpeg') out = canvas.toDataURL(mime, q);
    while (dataUrlBytes(out) > PHOTO_TARGET_BYTES && q > 0.6) {
      q -= 0.06;
      out = canvas.toDataURL(mime, q);
    }
    return { dataUrl: out, w, h };
  } finally {
    revoke();
  }
}

/** Квадратная аватарка с обрезкой по центру */
export async function squareAvatar(file: File, size = 384): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось открыть картинку'));
      el.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    canvas.getContext('2d')!.drawImage(
      img,
      (img.naturalWidth - side) / 2,
      (img.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      size,
      size
    );
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}
