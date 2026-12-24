import { Camera } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

export const native = Capacitor.isNativePlatform();

export async function photoFromCamera(result) {
  const cameraTime = Date.parse(result.metadata?.creationDate);
  const capturedAt = new Date(Number.isFinite(cameraTime) ? cameraTime : Date.now()).toISOString();
  const location = result.webPath || (result.uri && Capacitor.convertFileSrc(result.uri));
  if (!location) throw new Error('The camera did not return a photo. Please try again.');
  const response = await fetch(location);
  if (!response.ok) throw new Error('The photo could not be opened. Please retake it.');
  const photo = new Blob([await response.blob()], { type: 'image/jpeg' });
  if (!photo.size || photo.size > 5 * 1024 * 1024) throw new Error('Please retake the photo. Maximum size is 5 MB.');
  return { photo, capturedAt };
}

export async function captureNativePhoto() {
  return photoFromCamera(await Camera.takePhoto({
    targetWidth: 1024,
    targetHeight: 1024,
    quality: 74,
    includeMetadata: true,
  }));
}

export async function captureLocation() {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Location request timed out.')), 20000);
  });
  try {
    const { coords, timestamp } = await Promise.race([
      Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 16000, maximumAge: 0 }),
      deadline,
    ]);
    return {
      latitude: coords.latitude,
      longitude: coords.longitude,
      accuracy: coords.accuracy,
      measuredAt: new Date(timestamp).toISOString(),
    };
  } finally {
    clearTimeout(timer);
  }
}

export function watchLocation(onUpdate, onError) {
  let watchId = null;
  let cancelled = false;
  Geolocation.watchPosition(
    { enableHighAccuracy: true, timeout: 16000, maximumAge: 5000 },
    (position, err) => {
      if (cancelled) return;
      if (err) {
        onError?.(err);
        return;
      }
      if (position?.coords) {
        onUpdate({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          measuredAt: new Date(position.timestamp).toISOString(),
        });
      }
    },
  ).then((id) => {
    if (cancelled && id) Geolocation.clearWatch({ id }).catch(() => {});
    else watchId = id;
  }).catch((err) => onError?.(err));

  return () => {
    cancelled = true;
    if (watchId) Geolocation.clearWatch({ id: watchId }).catch(() => {});
  };
}
