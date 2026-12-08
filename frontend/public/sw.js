self.addEventListener('push', (event) => {
  let message = { title: 'New food donation', body: 'A donor has posted food. Open SurplusReach to view it.', url: '/' }
  if (event.data) {
    try { message = { ...message, ...event.data.json() } } catch { message.body = event.data.text() }
  }
  event.waitUntil(self.registration.showNotification(message.title, {
    body: message.body,
    icon: '/favicon.svg',
    badge: '/favicon.svg',
    data: { url: message.url || '/' },
    tag: 'surplusreach-new-donation',
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
    const current = windows.find((window) => new URL(window.url).origin === self.location.origin)
    return current ? current.focus() : clients.openWindow(target)
  }))
})
