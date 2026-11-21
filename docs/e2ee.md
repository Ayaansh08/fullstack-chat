# End-to-End Encryption (`e2ee`)

## 1. Cryptographic Design & Architecture
The `e2ee` module implements client-side encryption using the standard **W3C Web Crypto API** (`crypto.subtle`) supported natively across modern browsers.
- **Key Agreement**: ECDH using curve `P-256` (`prime256v1`). Each user generates a key pair upon logging in.
- **Symmetric Cipher**: AES-GCM-256 with a unique, cryptographically random 12-byte initialization vector (IV) generated per message (`crypto.getRandomValues(new Uint8Array(12))`).
- **Key Derivation**: ECDH peer derivation (`crypto.subtle.deriveKey`) yields a 256-bit AES-GCM shared key for each pair of correspondents.
- **Client Storage**: Private keys are stored in IndexedDB (`postal_crypto_db/keys`) as `CryptoKey` objects.
- **Backup & Recovery Trade-off**: Web Crypto marks non-extractable keys as unexportable. To support device migration and key backups, keys are generated with `extractable=true`. At backup time, the private key JWK is wrapped with a user passphrase using PBKDF2 (100,000 iterations of SHA-256) and AES-GCM-256, downloaded as an encrypted JSON archive. The plain private key is never transmitted or stored on the server.

---

## 2. API Endpoints

| Method | Endpoint | Description | Payload | Response |
|---|---|---|---|---|
| `GET` | `/api/v1/e2ee/public-key/` | Retrieve own published public key | None | `{"username": "...", "public_key": "...", "key_version": 1}` |
| `POST` | `/api/v1/e2ee/public-key/` | Publish or update own public key | `{"public_key": "...", "key_version": 1}` | Public key object |
| `GET` | `/api/v1/e2ee/public-key/<username>/` | Retrieve public key for friend | None | Public key object (`403` for non-friends) |

---

## 3. Threat Model & Boundary Analysis

### What the Server CANNOT See:
- **Plaintext Message Contents**: Encrypted letters exist in the database and transit the network solely as `ciphertext` (AES-GCM encrypted payload) and `iv` (12-byte initialization vector).
- **Private Keys**: Private keys never leave the client's local IndexedDB. The server only stores public identity keys (`UserPublicKey`).
- **Passphrase**: Passphrase-based backup wrapping occurs entirely in the browser using PBKDF2.

### What the Server CAN See (Metadata):
- **Communication Graph**: The sender (`user`) and recipient (`recipient`) of every dispatch.
- **Timestamps**: When dispatches are sent and delivered (`timestamp`).
- **Ciphertext Length**: The byte length of the encrypted message.
- **Friendships & Profiles**: Social connections, display names, and profile avatars.

### Limitations & Honest Trade-offs:
1. **No Forward Secrecy**: The system uses static pairwise ECDH keys rather than the Double Ratchet Algorithm (Signal protocol). If a device's IndexedDB private key is compromised, all past dispatches between that user and their peers could theoretically be decrypted if captured.
2. **Metadata Visibility**: Traffic analysis can determine communication frequency and timing.
3. **Key-Change Warnings**: The client alerts if a correspondent publishes a new public key version, requiring re-verification of the customs safety number.
4. **Platform Analytics & Search**: Because message bodies are strictly opaque ciphertext, server-side full-text search and staff dashboard analytics can only evaluate volume, timestamps, and metadata. No other backend module may inspect or process message bodies.

---

## 4. Verification Checklist
- [x] Client generates ECDH P-256 key pair and publishes public key JWK.
- [x] Server stores only `UserPublicKey` separate from user profiles.
- [x] `MessageModel` supports nullable `ciphertext`, `iv`, `key_version`, and `is_encrypted`.
- [x] Non-friends receive `403 Forbidden` when attempting to fetch public keys.
- [x] Safety number computed deterministically from SHA-256 hash of sorted public keys.
- [x] Key backup exports encrypted JSON bundle; key restore decrypts and imports into IndexedDB.
