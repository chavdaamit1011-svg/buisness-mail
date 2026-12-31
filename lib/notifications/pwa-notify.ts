export interface PwaNotificationInput {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  requireInteraction?: boolean;
}

/**
 * Fires a native OS / Mobile PWA notification via ServiceWorkerRegistration.showNotification
 * (required on Android/iOS PWAs) with fallback to the standard Web Notification API.
 */
export async function sendPwaSystemNotification(
  input: PwaNotificationInput
): Promise<boolean> {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return false;
  }
  if (Notification.permission !== "granted") {
    return false;
  }

  const options: NotificationOptions & { vibrate?: number[] } = {
    body: input.body,
    icon: "/favicon.png",
    badge: "/favicon.png",
    tag: input.tag || `onebox-${Date.now()}`,
    requireInteraction: Boolean(input.requireInteraction),
    vibrate: [150, 80, 150],
    data: { url: input.url || "/inbox" },
  };

  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(input.title, options);
        return true;
      }
    }
    const n = new Notification(input.title, options);
    n.onclick = () => {
      window.focus();
      if (input.url && window.location.pathname !== input.url) {
        window.location.assign(input.url);
      }
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}
