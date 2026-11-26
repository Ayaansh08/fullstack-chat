# Django Chat Application

A full-stack, person-to-person chat application built using **Python, Django, HTML, CSS, JavaScript, REST API, and WebSockets**. Designed as a clean and robust project suitable for a college Full Stack Development Lab.

**GitHub Repository:** [https://github.com/gaurav4707/Django_chat_app](https://github.com/gaurav4707/Django_chat_app)

---

## Technology Stack

- **Backend:** Python, Django
- **REST API:** Django REST Framework (DRF)
- **Real-Time Communication:** WebSockets via Django Channels
- **Database:** SQLite (default, database-backed message storage) or MySQL
- **Frontend:** HTML, CSS, JavaScript (jQuery, Bootstrap)

---

## Main Features

- **Person-to-Person Messaging:** Direct, 1-on-1 private messaging between registered users.
- **Conversation Selection:** Intuitive conversation list displaying available users and chat history.
- **Recent 10–15 Message Retrieval:** Efficiently loads the latest 15 messages upon selecting a conversation to minimize initial load time.
- **REST API-Based Message Operations:**
  - `GET /api/v1/conversation/` – Retrieve conversation list.
  - `GET /api/v1/message/?target=<username>` – Retrieve recent messages for a conversation.
  - `GET /api/v1/message/<id>/` – Retrieve a specific message.
  - `POST /api/v1/message/` – Send a new message.
- **Real-Time WebSocket Notifications:** Real-time push notifications over WebSockets when new messages arrive, eliminating continuous polling.
- **Database-Backed Message Storage:** All messages are persistently stored with sender, recipient, timestamp, and body.
- **Social Graph & Profiles (`accounts_social`):** Custom user profile with avatar upload/resizing (Pillow), bio, status, last seen, mutual friendship verification, incoming/outgoing request workflows, and friendship-gated messaging.
- **24-Hour Ephemeral Stories (`stories`):** Dispatches/stories with automatic 24-hour expiration (`expires_at__gt=now()`), image or text+color, viewer tracking, friend-only visibility, and `purge_expired_stories` command.
- **End-to-End Encryption (`e2ee`):** Web Crypto API ECDH P-256 key exchange, AES-GCM-256 message encryption, PBKDF2 passphrase key backup/restore, safety numbers, and zero-knowledge storage on the server.
- **Platform Services & Analytics (`platform`):** Atomic unread tracking with `select_for_update()`, Web Push notification support via `pywebpush`, metadata event tracking (`ActivityEvent`), and staff-only "Broadsheet" editorial analytics dashboard (`/dashboard/`).
- **Mist & Citron UI:** Apple-inspired product minimalism with `Bricolage Grotesque`, `Figtree`, and `Geist Mono` typography, light/dark themes, inline SVG icon sprite, and dependency-free motion effects inspired by [reactbits.dev](https://reactbits.dev).

---

## Installation & Setup Instructions

### 1. Clone the Repository
```bash
git clone https://github.com/gaurav4707/Django_chat_app.git
cd Django_chat_app
```

### 2. Create and Activate a Virtual Environment
- **On Windows (PowerShell):**
  ```powershell
  python -m venv .venv
  .venv\Scripts\Activate.ps1
  ```
- **On Linux / macOS:**
  ```bash
  python3 -m venv .venv
  source .venv/bin/activate
  ```

### 3. Install Dependencies
```bash
pip install -r requirements.txt
```

### 4. Apply Database Migrations
```bash
python manage.py migrate
```

### 5. Create Test Users / Superuser
Create an administrator account:
```bash
python manage.py createsuperuser
```
Or create quick test users via the Django shell:
```bash
python manage.py shell -c "from django.contrib.auth.models import User; User.objects.create_user('alice', '', 'alice123') if not User.objects.filter(username='alice').exists() else None; User.objects.create_user('bob', '', 'bob123') if not User.objects.filter(username='bob').exists() else None;"
```

### 6. Start the Django Development Server
```bash
python manage.py runserver
```
Access the application in your browser at `http://127.0.0.1:8000/`.

---

## Redis Configuration (Optional)

By default, the application runs out-of-the-box with **zero external dependencies** using Django Channels' `InMemoryChannelLayer` and SQLite.

If you wish to run a multi-process or production-like channel layer with Redis:

1. Install and start Redis on your machine:
   - **Linux / macOS:** `redis-server`
   - **Docker:** `docker run -p 6379:6379 -d redis`
   - **Windows:** Run Redis via WSL or Memurai / native Redis service.
2. Enable Redis in your environment:
   - **Windows (PowerShell):**
     ```powershell
     $env:USE_REDIS="1"
     python manage.py runserver
     ```
   - **Linux / macOS:**
     ```bash
     export USE_REDIS=1
     python manage.py runserver
     ```
3. Additional environment variables (optional):
   - `REDIS_HOST` (default: `127.0.0.1`)
   - `REDIS_PORT` (default: `6379`)

---

## Management Commands & Background Tasks

- **Purge Expired Stories:**
  ```bash
  python manage.py purge_expired_stories
  ```
  Deletes stories past their 24-hour expiration window along with associated image files on disk.

- **Environment Configuration:**
  Copy `.env.example` to `.env` to configure optional Web Push (VAPID) settings:
  ```env
  VAPID_PUBLIC_KEY=...
  VAPID_PRIVATE_KEY=...
  VAPID_ADMIN_EMAIL=mailto:admin@example.com
  ```

---

## Running Automated Tests

To verify that the application and API endpoints work properly, run:
```bash
python manage.py test
```

---

## License & Attribution

This project is open source and available under the terms of the [MIT License](LICENSE).
Original implementation Copyright (c) 2018 Guillermo Colmenero.
Configured and maintained by Gaurav ([https://github.com/gaurav4707/Django_chat_app](https://github.com/gaurav4707/Django_chat_app)).
