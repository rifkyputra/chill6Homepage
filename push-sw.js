self.addEventListener('push', event => {
  const payload = event.data?.json() ?? {};
  const title = (payload.title || 'Story pulau').replace(/(^|\s)momen\b/gi, '$1Story');
  const body = (payload.body || 'Ada Story baru di pulau.').replace(/(^|\s)momen\b/gi, '$1Story');
  event.waitUntil(self.registration.showNotification(title, {body}));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow('https://chill6.space/lounge'));
});
