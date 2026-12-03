/**
 * Utilidades de procesamiento y compresión de fotografías para ENSING.
 * Optimiza capturas de cámara y archivos de galería para transmisión rápida en campo.
 */

export const isPhotoValue = (val) => {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/')) return true;
  if (/^https?:\/\/.+/i.test(trimmed)) {
    return (
      /\.(jpe?g|png|webp|gif|heic)(\?.*)?$/i.test(trimmed) ||
      trimmed.includes('/storage/v1/object/public/') ||
      trimmed.includes('res.cloudinary.com')
    );
  }
  return false;
};

export const estimateDataUrlKB = (dataUrl = '') => {
  if (!dataUrl || !dataUrl.startsWith('data:')) return null;
  const idx = dataUrl.indexOf(',');
  if (idx === -1) return null;
  const base64Len = dataUrl.length - idx - 1;
  return Math.max(1, Math.round((base64Len * 3) / 4 / 1024));
};

export const dataUrlToBlob = (dataUrl) => {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
};

/**
 * Comprime un archivo de imagen (cámara o galería) usando Canvas HTML5.
 * Mantiene proporción, reduce peso a ~60-120 KB y genera JPEG universal.
 */
export const compressImageFile = (file, { maxDimension = 1150, quality = 0.72 } = {}) => {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No se seleccionó ningún archivo.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.onload = (ev) => {
      const img = new Image();
      img.onerror = () => reject(new Error('El archivo seleccionado no es una imagen válida.'));
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > maxDimension || height > maxDimension) {
            if (width >= height) {
              height = Math.round((height * maxDimension) / width);
              width = maxDimension;
            } else {
              width = Math.round((width * maxDimension) / height);
              height = maxDimension;
            }
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);

          let dataUrl = canvas.toDataURL('image/jpeg', quality);
          // Si aún supera ~190 KB, aplicar una segunda pasada más compacta
          if (estimateDataUrlKB(dataUrl) > 190) {
            dataUrl = canvas.toDataURL('image/jpeg', 0.56);
          }

          resolve({
            dataUrl,
            width,
            height,
            sizeKB: estimateDataUrlKB(dataUrl),
          });
        } catch (err) {
          reject(err);
        }
      };
      img.src = ev.target?.result;
    };
    reader.readAsDataURL(file);
  });
};

/**
 * Captura un fotograma en alta nitidez desde un elemento <video> de cámara en vivo.
 */
export const captureVideoFrame = (videoEl, { maxDimension = 1150, quality = 0.76 } = {}) => {
  if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) {
    throw new Error('La cámara aún no está lista para capturar.');
  }
  let width = videoEl.videoWidth;
  let height = videoEl.videoHeight;

  if (width > maxDimension || height > maxDimension) {
    if (width >= height) {
      height = Math.round((height * maxDimension) / width);
      width = maxDimension;
    } else {
      width = Math.round((width * maxDimension) / height);
      height = maxDimension;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(videoEl, 0, 0, width, height);

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return {
    dataUrl,
    width,
    height,
    sizeKB: estimateDataUrlKB(dataUrl),
  };
};
