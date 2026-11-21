/**
 * Postal Service Worker for Web Push Notifications
 */

self.addEventListener('push', function (event) {
    if (!event.data) return;

    let payload;
    try {
        payload = event.data.json();
    } catch (e) {
        payload = {
            title: 'Postal Dispatch',
            body: event.data.text()
        };
    }

    // Never show plaintext message contents: only "New message from <display name>"
    const title = payload.title || 'Postal Dispatch';
    const options = {
        body: payload.body || 'New incoming letter received.',
        icon: '/static/img/icons.svg',
        badge: '/static/img/icons.svg',
        tag: payload.tag || 'postal-dispatch',
        data: {
            url: '/'
        }
    };

    event.waitUntil(
        self.registration.showNotification(title, options)
    );
});

self.addEventListener('notificationclick', function (event) {
    event.notification.close();
    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
            for (let i = 0; i < clientList.length; i++) {
                const client = clientList[i];
                if (client.url === '/' && 'focus' in client) {
                    return client.focus();
                }
            }
            if (clients.openWindow) {
                return clients.openWindow('/');
            }
        })
    );
});
