'use client';

import { useState, useEffect, useCallback } from 'react';

/**
 * usePWAInstall — Hook for managing installation of the app as a PWA
 *
 * Returns:
 *  - canInstall: boolean — whether installation is possible now
 *  - install: function — call to trigger the install prompt
 *  - installed: boolean — whether it was just installed
 *  - isInstalled: boolean — whether the app is currently installed (standalone mode)
 *  - isSupported: boolean — whether the browser supports PWA installation
 */
export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [canInstall, setCanInstall] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isSupported, setIsSupported] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;

    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    const isApple = /iphone|ipad|ipod/.test(userAgent) && !window.MSStream;
    setIsIOS(isApple);

    setIsSupported(
      'serviceWorker' in navigator &&
      ('BeforeInstallPromptEvent' in window || isApple)
    );

    if (isStandalone) return;

    if (isApple) {
      setCanInstall(true);
      return;
    }

    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setCanInstall(true);
    };

    const handleAppInstalled = () => {
      setDeferredPrompt(null);
      setCanInstall(false);
      setIsInstalled(true);
      setInstalled(true);
      setTimeout(() => setInstalled(false), 3000);
    };

    const handleDisplayModeChange = (e) => {
      setIsInstalled(e.matches);
    };

    const displayModeMedia = window.matchMedia('(display-mode: standalone)');
    displayModeMedia.addEventListener('change', handleDisplayModeChange);

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      displayModeMedia.removeEventListener('change', handleDisplayModeChange);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (isIOS) {
      // Won't do anything because iOS installation needs custom UI (handled in component)
      return;
    }
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
      setCanInstall(false);
      setIsInstalled(true);
    }
  }, [deferredPrompt, isIOS]);

  return { canInstall, install, installed, isInstalled, isSupported, isIOS };
}
