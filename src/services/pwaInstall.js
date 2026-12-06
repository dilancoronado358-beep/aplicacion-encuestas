import { useState, useEffect } from 'react';

const APK_PUBLIC_PATH = '/ensing-android.apk';

let deferredPromptEvent = null;
let installedInSession = false;
let apkAvailableCache = null;
let apkCheckPromise = null;
const listeners = new Set();

const notifyAll = () => {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {}
  });
};

export const isRunningStandalone = () => {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.navigator && window.navigator.standalone === true) return true;
    if (document.referrer && document.referrer.startsWith('android-app://')) return true;
  } catch {}
  return installedInSession;
};

export const isAndroidDevice = () => {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
};

export const isIOSDevice = () => {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
};

export const checkApkAvailable = async () => {
  if (apkAvailableCache !== null) return apkAvailableCache;
  if (apkCheckPromise) return apkCheckPromise;
  apkCheckPromise = (async () => {
    try {
      const res = await fetch(APK_PUBLIC_PATH, { method: 'HEAD', cache: 'no-store' });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      // Evitar falsos positivos cuando el servidor SPA devuelve index.html con 200 OK
      apkAvailableCache = Boolean(res.ok && !ct.includes('text/html'));
    } catch {
      apkAvailableCache = false;
    }
    notifyAll();
    return apkAvailableCache;
  })();
  return apkCheckPromise;
};

export const getApkDownloadUrl = () => APK_PUBLIC_PATH;

export const initPwaInstallListener = () => {
  if (typeof window === 'undefined' || window.__ensingPwaListenerInit) return;
  window.__ensingPwaListenerInit = true;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPromptEvent = event;
    notifyAll();
  });

  window.addEventListener('appinstalled', () => {
    deferredPromptEvent = null;
    installedInSession = true;
    notifyAll();
  });
};

export const triggerNativeAndroidInstall = async () => {
  if (!deferredPromptEvent) return 'unavailable';
  try {
    deferredPromptEvent.prompt();
    const choice = await deferredPromptEvent.userChoice;
    deferredPromptEvent = null;
    if (choice?.outcome === 'accepted') {
      installedInSession = true;
      notifyAll();
      return 'accepted';
    }
    notifyAll();
    return 'dismissed';
  } catch {
    deferredPromptEvent = null;
    notifyAll();
    return 'unavailable';
  }
};

export const usePwaInstall = () => {
  const [, setTick] = useState(0);

  useEffect(() => {
    initPwaInstallListener();
    const cb = () => setTick((t) => t + 1);
    listeners.add(cb);
    checkApkAvailable();
    return () => {
      listeners.delete(cb);
    };
  }, []);

  return {
    isStandalone: isRunningStandalone(),
    canNativeInstall: Boolean(deferredPromptEvent),
    apkAvailable: Boolean(apkAvailableCache),
    isAndroid: isAndroidDevice(),
    isIOS: isIOSDevice(),
    apkUrl: APK_PUBLIC_PATH,
    installNative: triggerNativeAndroidInstall,
  };
};
