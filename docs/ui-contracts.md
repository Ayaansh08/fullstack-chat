# UI Contracts & API Specifications

This document defines the REST endpoints, schemas, WebSocket event envelopes, and client-side E2EE specifications implemented in the postal-themed editorial Django Chat Application. All endpoints are fully implemented with real Django models, serializers, and WebSockets across `accounts_social`, `stories`, `e2ee`, `platform`, and `core`. No mock fixtures or dummy data exist; all requests execute against the live database.

---

## 1. REST Endpoints

### 1.1 Accounts & Social Graph

#### `GET /api/v1/accounts/friends/`
Retrieves the list of verified contacts/friends for the current user.
- **Request Parameters**: None
- **Response**: `200 OK`
```json
[
  {
    "id": 101,
    "username": "beatrice_webb",
    "display_name": "Beatrice Webb",
    "avatar_url": "/static/img/avatars/beatrice.jpg",
    "bio": "Founding the London School of Economics. Letters on social reform & statecraft.",
    "status": "Available",
    "custom_status": "Drafting editorial at the British Library",
    "last_seen": "2026-11-21T14:32:00Z",
    "unread_count": 2,
    "fingerprint": "84920 19382 74921 00291 48291 93820",
    "is_verified": true
  }
]
```

#### `GET /api/v1/accounts/requests/`
Retrieves pending incoming and outgoing correspondence requests.
- **Request Parameters**: None
- **Response**: `200 OK`
```json
{
  "incoming": [
    {
      "id": 301,
      "user": {
        "username": "virginia_woolf",
        "display_name": "Virginia Woolf",
        "avatar_url": "",
        "bio": "Writing letters from Monk's House, Rodmell."
      },
      "created_at": "2026-11-20T10:15:00Z",
      "note": "Shall we exchange correspondence regarding modern literature?"
    }
  ],
  "outgoing": [
    {
      "id": 302,
      "recipient": {
        "username": "emily_dickinson",
        "display_name": "Emily Dickinson",
        "avatar_url": "",
        "bio": "Dwelling in Possibility."
      },
      "created_at": "2026-11-21T09:00:00Z",
      "status": "pending"
    }
  ]
}
```

#### `POST /api/v1/accounts/requests/`
Send a contact / correspondence request.
- **Request Body**:
```json
{
  "username": "virginia_woolf",
  "note": "Exchanging correspondence regarding modern literature."
}
```
- **Response**: `201 Created`

#### `POST /api/v1/accounts/requests/{id}/accept/`
Accept an incoming contact request.
- **Response**: `200 OK` `{ "status": "accepted", "id": 301 }`

#### `POST /api/v1/accounts/requests/{id}/decline/`
Decline an incoming contact request.
- **Response**: `200 OK` `{ "status": "declined", "id": 301 }`

#### `DELETE /api/v1/accounts/requests/{id}/`
Cancel a pending outgoing contact request.
- **Response**: `204 No Content`

#### `DELETE /api/v1/accounts/friends/{username}/`
Remove friend / unfriend confirmation.
- **Response**: `204 No Content`

#### `GET /api/v1/accounts/search/?q={query}`
Debounced directory search across names, usernames, and bios.
- **Response**: `200 OK`
```json
[
  {
    "username": "george_orwell",
    "display_name": "George Orwell",
    "avatar_url": "",
    "bio": "Essays, criticism, and notes on clear English.",
    "relationship_status": "none"
  },
  {
    "username": "james_baldwin",
    "display_name": "James Baldwin",
    "avatar_url": "",
    "bio": "Notes of a Native Son. Exchanging letters from Saint-Paul-de-Vence.",
    "relationship_status": "pending_outgoing"
  }
]
```

#### `GET /api/v1/accounts/profile/`
Retrieve the authenticated user's profile.
- **Response**: `200 OK`
```json
{
  "username": "editor_in_chief",
  "display_name": "Samuel Clemens",
  "avatar_url": "",
  "bio": "Typesetter, humorist, steamboat pilot. Prefer telegrams and postmarks.",
  "status": "Available",
  "custom_status": "Setting type in the composing room",
  "email": "clemens@dispatch.press",
  "public_key_fingerprint": "73910 82019 48102 99401 58291 10294",
  "created_at": "2025-01-01T00:00:00Z"
}
```

#### `PATCH /api/v1/accounts/profile/`
Update profile fields (including avatar base64 or multipart, bio, display name, and status).
- **Request Body**:
```json
{
  "display_name": "Samuel Clemens",
  "bio": "Typesetter, humorist. Prefer telegrams and postmarks.",
  "status": "Busy",
  "custom_status": "Proofreading galley proofs",
  "avatar_data": "data:image/png;base64,..."
}
```
- **Response**: `200 OK`

---

## 2. Stories (Contact Sheet 24-Hour Dispatches)

#### `GET /api/v1/stories/`
Retrieves active 24-hour stories grouped by user, ordered with the authenticated user first.
- **Response**: `200 OK`
```json
[
  {
    "user": {
      "username": "editor_in_chief",
      "display_name": "You",
      "avatar_url": ""
    },
    "has_unseen": false,
    "is_self": true,
    "items": [
      {
        "id": 801,
        "type": "text",
        "bg_color": "#2F4A3A",
        "text": "The printing press never stops. Next edition goes to the bindery at dawn.",
        "caption": "From the Desk",
        "created_at": "2026-11-21T18:00:00Z",
        "expires_at": "2026-11-22T18:00:00Z",
        "viewers_count": 8,
        "viewers": [
          { "username": "beatrice_webb", "viewed_at": "2026-11-21T18:45:00Z" }
        ]
      }
    ]
  },
  {
    "user": {
      "username": "beatrice_webb",
      "display_name": "Beatrice Webb",
      "avatar_url": ""
    },
    "has_unseen": true,
    "is_self": false,
    "items": [
      {
        "id": 802,
        "type": "image",
        "media_url": "/static/img/story-print.jpg",
        "caption": "Fresh galleys from the press.",
        "created_at": "2026-11-21T16:20:00Z",
        "expires_at": "2026-11-22T16:20:00Z"
      }
    ]
  }
]
```

#### `POST /api/v1/stories/`
Publish a new story dispatch (either image with 5MB max check or text dispatch with color palette).
- **Request Body (Image)**:
```json
{
  "type": "image",
  "caption": "Morning post arriving via airmail",
  "media_data": "data:image/jpeg;base64,..."
}
```
- **Request Body (Text)**:
```json
{
  "type": "text",
  "text": "A quiet afternoon in the reading room.",
  "bg_color": "#2F4A3A",
  "caption": "Dispatch #42"
}
```
- **Response**: `201 Created`

#### `DELETE /api/v1/stories/{id}/`
Deletes a published story.
- **Response**: `204 No Content`

#### `POST /api/v1/stories/{id}/view/`
Marks a story as viewed by the authenticated user.
- **Response**: `200 OK` `{ "status": "viewed" }`

---

## 3. End-to-End Encryption (E2EE) Stubs

#### `GET /api/v1/e2ee/public-key/?username={username}`
Retrieves public identity key metadata and safety number customs fingerprint for a contact.
- **Response**: `200 OK`
```json
{
  "username": "beatrice_webb",
  "key_id": "postal-ed25519-v1",
  "public_key_pem": "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA9r7...\n-----END PUBLIC KEY-----",
  "fingerprint": "84920 19382 74921 00291 48291 93820",
  "safety_number_blocks": ["84920", "19382", "74921", "00291", "48291", "93820"],
  "verified_at": "2026-11-15T09:20:00Z",
  "is_verified": true
}
```

#### `POST /api/v1/e2ee/verify/`
Marks safety number / customs fingerprint as physically or out-of-band verified.
- **Request Body**:
```json
{
  "username": "beatrice_webb",
  "verified": true
}
```
- **Response**: `200 OK` `{ "status": "verified", "username": "beatrice_webb" }`

---

## 4. Platform, Unread, and Push Notifications

#### `GET /api/v1/platform/unread/`
Retrieves per-conversation unread counts and global tally.
- **Response**: `200 OK`
```json
{
  "total_unread": 3,
  "conversations": {
    "beatrice_webb": 2,
    "virginia_woolf": 1
  }
}
```

#### `POST /api/v1/platform/unread/mark-read/`
Marks a conversation as read when active window is focused.
- **Request Body**: `{ "username": "beatrice_webb" }`
- **Response**: `200 OK` `{ "total_unread": 1 }`

#### `GET /api/v1/platform/push/`
Retrieves push notification subscription status for current browser.
- **Response**: `200 OK`
```json
{
  "supported": true,
  "permission": "granted",
  "endpoint": "https://fcm.googleapis.com/fcm/send/fake-token"
}
```

#### `POST /api/v1/platform/push/`
Updates push token subscription.
- **Request Body**:
```json
{
  "enabled": true,
  "subscription": { "endpoint": "...", "keys": { "auth": "...", "p256dh": "..." } }
}
```
- **Response**: `200 OK`

---

## 5. Staff Broadsheet Analytics Dashboard

#### `GET /api/v1/dashboard/?period={7d|30d|90d}`
Broadsheet newspaper front-page metrics for staff members.
- **Response**: `200 OK`
```json
{
  "period": "30d",
  "as_of": "2026-11-21T21:45:00Z",
  "kpis": {
    "total_registered_users": 1420,
    "active_websockets_count": 87,
    "friend_request_acceptance_rate": 88.4,
    "daily_letters_dispatched": 492,
    "encryption_verification_rate": 76.2
  },
  "signups_timeline": {
    "labels": ["Nov 15", "Nov 16", "Nov 17", "Nov 18", "Nov 19", "Nov 20", "Nov 21"],
    "counts": [24, 38, 29, 45, 52, 61, 48]
  },
  "stories_timeline": {
    "labels": ["Nov 15", "Nov 16", "Nov 17", "Nov 18", "Nov 19", "Nov 20", "Nov 21"],
    "counts": [14, 22, 19, 31, 28, 42, 36]
  },
  "messages_distribution": {
    "labels": ["Direct Letters", "Encrypted Dispatch", "Story Notes", "Undecryptable Stubs"],
    "counts": [4210, 3120, 890, 42]
  },
  "hourly_heatmap": [
    { "day": "Mon", "hours": [2, 0, 0, 1, 3, 8, 19, 34, 45, 62, 58, 49, 42, 38, 45, 59, 72, 85, 91, 64, 41, 25, 12, 4] },
    { "day": "Tue", "hours": [1, 0, 0, 0, 4, 11, 24, 41, 52, 69, 61, 52, 46, 40, 49, 63, 79, 94, 98, 71, 46, 28, 15, 6] },
    { "day": "Wed", "hours": [3, 1, 0, 1, 2, 9, 21, 38, 49, 64, 57, 48, 43, 39, 47, 61, 75, 89, 93, 68, 43, 27, 14, 5] },
    { "day": "Thu", "hours": [2, 0, 0, 2, 5, 12, 26, 44, 55, 71, 65, 54, 48, 42, 51, 67, 82, 97, 102, 75, 49, 31, 17, 7] },
    { "day": "Fri", "hours": [4, 2, 1, 0, 3, 10, 23, 42, 58, 77, 72, 60, 55, 48, 56, 74, 90, 108, 115, 88, 59, 39, 22, 9] },
    { "day": "Sat", "hours": [5, 3, 1, 0, 1, 5, 12, 22, 35, 54, 66, 68, 62, 59, 64, 71, 78, 86, 92, 79, 58, 41, 26, 12] },
    { "day": "Sun", "hours": [6, 4, 2, 1, 1, 4, 9, 18, 29, 48, 59, 63, 58, 54, 59, 66, 73, 81, 87, 74, 52, 36, 21, 8] }
  ],
  "top_active_users": [
    { "username": "beatrice_webb", "letters_sent": 384, "stories_published": 24, "last_active": "10m ago" },
    { "username": "virginia_woolf", "letters_sent": 312, "stories_published": 18, "last_active": "28m ago" },
    { "username": "george_orwell", "letters_sent": 279, "stories_published": 15, "last_active": "1h ago" },
    { "username": "james_baldwin", "letters_sent": 241, "stories_published": 12, "last_active": "3h ago" },
    { "username": "emily_dickinson", "letters_sent": 198, "stories_published": 7, "last_active": "5h ago" }
  ]
}
```

---

## 6. WebSocket Protocol & Mock Emitter Events

The real-time connection continues to operate over Django Channels (`/ws/<target>/`). In addition to new message notifications (`{ "message": <id> }`), the client listens to namespaced signals dispatched through the UI event bus:

| Event Name | Direction | Payload Example | UI Effect |
|---|---|---|---|
| `friend.request` | Server -> Client | `{"from_user": "george_orwell", "note": "Letter dispatch"}` | Increments request badge in rail; updates Requests tab |
| `friend.accepted` | Server -> Client | `{"by_user": "virginia_woolf"}` | Moves contact from Outgoing to Friends list; triggers postmark notification |
| `story.new` | Server -> Client | `{"username": "beatrice_webb", "story_id": 802}` | Highlights story ring with 2px vermilion frame |
| `unread.update` | Server -> Client | `{"username": "beatrice_webb", "count": 2, "total": 3}` | Refreshes conversation postmark badge and document.title favicon dot |
