# 24-Hour Stories (`stories`)

## 1. Overview & Architecture
The `stories` app provides ephemeral 24-hour circular dispatches presented as contact-sheet film frames.
- **Expiration Policy**: Dispatches expire 24 hours after creation (`expires_at = created_at + 24h`). Every query strictly filters `expires_at__gt=timezone.now()`, ensuring that expired content is never delivered even without background cron execution.
- **Media Cleanup**: The management command `purge_expired_stories` purges expired stories and unlinks orphaned image files from media storage.
- **Visibility Guarantee**: Only the story author and their accepted friends (queried via `accounts_social.services.get_friend_ids`) are permitted to retrieve and view stories.
- **Real-Time Notification**: When a new story is dispatched, a `story.new` Channels WebSocket notification is pushed to all online friends.

---

## 2. API Endpoints

| Method | Endpoint | Description | Payload | Response |
|---|---|---|---|---|
| `GET` | `/api/v1/stories/` | List active stories grouped by user | None | User story groups with `has_unseen` and `is_self` |
| `POST` | `/api/v1/stories/` | Publish new story dispatch | Multipart or JSON (image/text, caption, color) | Created story JSON (`201 Created`) |
| `POST` | `/api/v1/stories/<id>/view/` | Record story view | None | `{"status": "viewed"}` (`200 OK`) |
| `GET` | `/api/v1/stories/<id>/viewers/` | View readership list (Author only) | None | List of viewers (`403` for non-author) |
| `DELETE` | `/api/v1/stories/<id>/` | Delete own story (Author only) | None | `204 No Content` (`403` for non-author) |

---

## 3. Management Command
```bash
python manage.py purge_expired_stories
```
Deletes stories where `expires_at <= timezone.now()` and removes their image assets from disk.

---

## 4. Verification Checklist & Screenshots
- [x] Ephemeral 24h expiration timestamp automatically calculated on creation.
- [x] Active filter `expires_at__gt=now()` enforced on all listing and viewing queries.
- [x] Visibility restricted to mutual accepted friends.
- [x] Viewers list accessible only to the story author (returns `403 Forbidden` for other users).
- [x] Deleting a story removes the media file from disk storage.
- [x] WebSocket `story.new` signal dispatched to friend channel groups.
