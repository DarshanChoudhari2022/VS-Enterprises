import { displayTime } from '../records.js';

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read image.')); };
    img.src = url;
  });
}

export async function compressImage(blob, maxDim = 1024, quality = 0.72) {
  const img = await loadImage(blob);
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
  canvas.height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((out) => {
      if (out) resolve(out);
      else reject(new Error('Image compression failed.'));
    }, 'image/jpeg', quality);
  });
}

export async function stampAndCompressPhoto(blob, meta = {}) {
  const img = await loadImage(blob);
  const maxDim = 1024;
  const w0 = img.naturalWidth || img.width;
  const h0 = img.naturalHeight || img.height;
  const scale = Math.min(1, maxDim / Math.max(w0, h0));
  const width = Math.max(1, Math.round(w0 * scale));
  const height = Math.max(1, Math.round(h0 * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);

  // Burn GPS coordinates, timestamp, and punch type onto the photo
  const barHeight = Math.max(54, Math.round(height * 0.13));
  ctx.fillStyle = 'rgba(20, 12, 10, 0.72)';
  ctx.fillRect(0, height - barHeight, width, barHeight);

  const fontSize = Math.max(12, Math.round(barHeight * 0.25));
  ctx.fillStyle = '#fff9f0';
  ctx.font = `bold ${fontSize}px system-ui, sans-serif`;

  const tag = meta.punchType === 'out' ? 'LOG OUT' : meta.punchType === 'in' ? 'LOG IN' : (meta.label || 'CHECK-IN');
  const timeLine = `${tag} · ${displayTime(meta.capturedAt || new Date().toISOString())}`;
  const gpsLine = meta.location
    ? `GPS: ${meta.location.latitude.toFixed(5)}, ${meta.location.longitude.toFixed(5)} (±${Math.round(meta.location.accuracy)}m)`
    : 'GPS: Pending';
  const siteLine = meta.site ? `Site: ${meta.site}` : '';

  const pad = 12;
  ctx.fillText(timeLine, pad, height - barHeight + fontSize + 6);
  ctx.font = `${Math.max(11, fontSize - 1)}px system-ui, sans-serif`;
  ctx.fillText(siteLine ? `${gpsLine} · ${siteLine}` : gpsLine, pad, height - 12);

  return new Promise((resolve, reject) => {
    canvas.toBlob((out) => {
      if (out) resolve(out);
      else reject(new Error('Could not stamp photo.'));
    }, 'image/jpeg', 0.72);
  });
}
