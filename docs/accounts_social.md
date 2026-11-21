# Accounts & Social Graph (`accounts_social`)

## 1. Overview & Setup
The `accounts_social` app implements the friend network, user profile with avatar image handling, and strict messaging restrictions. It provides the foundation upon which direct messaging, stories visibility, and cryptographic key sharing depend.

### Key Capabilities
- **Profile**: One-to-one link with `auth.User`, supporting avatar image uploads (validated and cropped to a square up to 512×512 using Pillow), bio, custom activity notes, and throttled `last_seen` timestamps.
- **Friendship**: Direct graph with bidirectional uniqueness, preventing self-friendship via database constraints.
- **Messaging Boundary**: Both `MessageModelViewSet` and `ConversationViewSet` enforce that only accepted friends can view, retrieve, or send messages to each other.
- **Real-Time Push**: Channels WebSocket events `friend.request` and `friend.accepted` are pushed to user-specific channel groups (`<user_id>`).

---

## 2. API Endpoints

| Method | Endpoint | Description | Request Payload | Response |
|---|---|---|---|---|
| `GET` | `/api/v1/accounts/friends/` | List all accepted friends | None | Array of friend user objects |
| `DELETE` | `/api/v1/accounts/friends/<username>/` | Remove / unfriend user | None | `{"status": "unfriended"}` |
| `GET` | `/api/v1/accounts/requests/` | Incoming & outgoing requests | None | `{"incoming": [...], "outgoing": [...]}` |
| `POST` | `/api/v1/accounts/requests/` | Send friendship request | `{"username": "bob", "note": "..."}` | `{"status": "requested", "id": 1}` |
| `POST` | `/api/v1/accounts/requests/<id>/accept/` | Accept incoming request | None | `{"status": "accepted", "id": 1}` |
| `POST` | `/api/v1/accounts/requests/<id>/decline/` | Decline incoming request | None | `{"status": "declined", "id": 1}` |
| `DELETE` | `/api/v1/accounts/requests/<id>/` | Cancel outgoing request | None | `204 No Content` |
| `GET` | `/api/v1/accounts/search/?q=<query>` | Directory search | None | Array of matching users with relationship |
| `GET` | `/api/v1/accounts/profile/` | Fetch own profile | None | Own Profile JSON |
| `PATCH` | `/api/v1/accounts/profile/` | Update profile / avatar | Multipart or JSON | Updated Profile JSON |
| `GET` | `/api/v1/accounts/profile/<username>/` | View other user profile | None | Read-only profile JSON |

---

## 3. Services API (`accounts_social.services`)

```python
from accounts_social.services import are_friends, get_friend_ids, touch_last_seen

# Check if two users are mutual accepted friends
is_mutual = are_friends(user_a, user_b)

# Get the set of all user IDs who are friends with user
friend_ids = get_friend_ids(user)

# Update last_seen throttled by 60s cache window
touch_last_seen(user)
```

---

## 4. Verification Checklist & Screenshots
- [x] Profile auto-creation on user registration via `post_save` signal.
- [x] Data migration backfills existing accounts with profiles.
- [x] Sending friend request emits `friend.request` WebSocket signal to recipient.
- [x] Accepting friend request emits `friend.accepted` signal to requester.
- [x] Unfriend removes the pair bidirectionally.
- [x] Non-friends receive `403 Forbidden` when attempting to POST messages or view message histories.
- [x] Avatar uploads restricted to valid image types under 5 MB, cropped square via Pillow.
