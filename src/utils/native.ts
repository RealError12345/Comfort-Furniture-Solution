import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Geolocation } from '@capacitor/geolocation';

/**
 * Helpers for running inside an Android/iOS app shell (Capacitor). In a normal browser every
 * function here is a no-op or falls back to the standard web behaviour.
 */
export const isNativeApp = (): boolean => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

const safeName = (n: string) => n.replace(/[^\w.\- ]+/g, '_');

/** Writes the file to app storage and opens the system share sheet (Save to Files, WhatsApp, Drive…). */
export async function saveFileNative(blob: Blob, fileName: string, title?: string): Promise<'shared' | 'cancelled'> {
  const path = `${Date.now()}-${safeName(fileName)}`;
  const written = await Filesystem.writeFile({ path, data: await blobToBase64(blob), directory: Directory.Cache });
  try {
    await Share.share({ title: title || fileName, files: [written.uri], dialogTitle: title || fileName });
    return 'shared';
  } catch (e) {
    if (/cancel/i.test(String((e as Error)?.message))) return 'cancelled';
    throw e;
  }
}

export async function getNativePosition(timeoutMs: number): Promise<{ latitude: number; longitude: number; accuracy: number }> {
  let perm = await Geolocation.checkPermissions();
  if (perm.location !== 'granted') perm = await Geolocation.requestPermissions({ permissions: ['location'] });
  if (perm.location !== 'granted') throw new Error('Location access is blocked. Allow location for this app in Android settings, then try again.');
  const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 });
  return { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy };
}

/**
 * Android Back button: go to the previous screen; only exit the app from the first screen.
 * `canGoBack` tells whether the app has a previous screen in its own history.
 */
export function installNativeBackButton(canGoBack: () => boolean): () => void {
  if (!isNativeApp()) return () => undefined;
  const handle = CapApp.addListener('backButton', () => {
    if (canGoBack()) window.history.back();
    else void CapApp.exitApp();
  });
  return () => {
    void handle.then((h) => h.remove());
  };
}
