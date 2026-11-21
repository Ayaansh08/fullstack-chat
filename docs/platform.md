# Platform Services & Staff Analytics (`platform`)

## 1. Overview & Setup
The `platform` module powers real-time unread tracking, push notifications, and staff editorial intelligence.

### Atomic Unread Tracking
We track unread counts per conversation using `ConversationReadState` with a `last_read_message` pointer updated atomically via `select_for_update()` inside a database transaction to prevent race conditions during high-volume letter delivery.

### Web Push Notifications (VAPID)
- **Service Worker**: Served at the root scope `/sw.js` (forwarding to `static/sw.js`).
- **Zero Content Leakage Guarantee**: The payload transmitted across third-party push services (Apple APNs / Google FCM) **NEVER** contains decrypted or plaintext message bodies. Payloads strictly contain: `"New message from <display name>"`.
- **Browser Security Requirement**: Web Push requires HTTPS in production, or `localhost` / `127.0.0.1` during development.
- **VAPID Keys**: Configured via environment variables (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_ADMIN_EMAIL`). If keys are missing, the client falls back to the in-page HTML5 Notification API.

### Staff Broadsheet Dashboard (`/dashboard/`)
- Access strictly restricted to staff members (`is_staff=True`). Non-staff users receive a `403 Forbidden` response.
- **ActivityEvent Ledger**: Tracks event metadata (`signup`, `message_sent`, `friend_request_sent`, `friend_request_accepted`, `story_posted`) without ever capturing message bodies.
- Real database aggregates: active websockets count (monitored in cache), friend-request acceptance percentage, daily letters dispatched, hourly correspondence heatmap, and CSV export.

---

## 2. API Endpoints

| Method | Endpoint | Description | Payload | Response |
|---|---|---|---|---|
| `GET` | `/api/v1/platform/unread/` | Total & per-conversation unread count | None | `{"total_unread": 0, "conversations": {...}}` |
| `POST` | `/api/v1/platform/unread/mark-read/` | Mark conversation read atomically | `{"username": "bob"}` | Updated unread count JSON |
| `GET` | `/api/v1/platform/push/` | Get push subscription status | None | `{"supported": true, "permission": "..."}` |
| `POST` | `/api/v1/platform/push/` | Subscribe / unsubscribe push token | `{"enabled": true, "subscription": {...}}` | `{"status": "subscribed"}` |
| `GET` | `/api/v1/platform/dashboard/` | Broadsheet analytics (Staff only) | None (`?period=7d\|30d\|90d`) | KPI numbers, timelines, heatmap, top users |
| `GET` | `/dashboard/` | Full-page Broadsheet template view | None | HTML page (`403` for non-staff) |

---

## 3. Verification Checklist & Screenshots
- [x] Atomic unread count updates via `select_for_update()`.
- [x] Push notifications delivered using `pywebpush` with zero message content exposure.
- [x] Active WebSocket connections tracked in cache on connect/disconnect.
- [x] `/dashboard/` and `/api/v1/platform/dashboard/` enforce staff access (`is_staff=True`).
- [x] Heatmap and timelines calculated from real `ActivityEvent` metadata.
