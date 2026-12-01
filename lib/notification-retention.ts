import type { Data, StoredNotification } from './model';

const retentionMilliseconds = 40 * 24 * 60 * 60 * 1000;

export function notificationCutoff(now = Date.now()) {
  return new Date(now - retentionMilliseconds).toISOString();
}

export function notificationIsExpired({createdAt}:Pick<StoredNotification,'createdAt'>,cutoff:string) {
  return createdAt < cutoff;
}

export function removeExpiredNotifications(data:Data) {
  if (!data.notifications?.length) return false;
  const cutoff = notificationCutoff();
  const retained = data.notifications.filter(notification=>!notificationIsExpired(notification,cutoff));
  if (retained.length===data.notifications.length) return false;
  data.notifications = retained;
  return true;
}
