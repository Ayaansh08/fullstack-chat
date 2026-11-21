/**
 * Postal Correspondence E2EE Module
 * Built using the standard Web Crypto API (SubtleCrypto) with ECDH P-256 and AES-GCM-256.
 * Zero external cryptographic dependencies.
 */

(function (window) {
    'use strict';

    const DB_NAME = 'postal_crypto_db';
    const DB_VERSION = 1;
    const STORE_NAME = 'keys';

    // Base64 utilities
    function bufferToBase64(buf) {
        const bin = String.fromCharCode.apply(null, new Uint8Array(buf));
        return window.btoa(bin);
    }

    function base64ToBuffer(b64) {
        const bin = window.atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
        }
        return bytes.buffer;
    }

    // IndexedDB helper
    function openDB() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = function (e) {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME);
                }
            };
            req.onsuccess = function (e) {
                resolve(e.target.result);
            };
            req.onerror = function (e) {
                reject(e.target.error);
            };
        });
    }

    async function getStoredItem(key) {
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const req = store.get(key);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    async function setStoredItem(key, val) {
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const req = store.put(val, key);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
    }

    const sharedKeyCache = {};

    const E2EE = {
        /**
         * Initialize user keys. If keys don't exist in IndexedDB, generate ECDH P-256 pair
         * and publish public key to the server.
         */
        init: async function (currentUser) {
            if (!currentUser) return;
            this.currentUser = currentUser;

            const existingPriv = await getStoredItem(`priv_${currentUser}`);
            const existingPub = await getStoredItem(`pub_${currentUser}`);

            if (!existingPriv || !existingPub) {
                await this.generateKeys(currentUser);
            } else {
                this.privateKey = existingPriv;
                this.publicKeyJwk = existingPub;
            }

            // Sync with backend if needed
            try {
                const pubKeyStr = JSON.stringify(this.publicKeyJwk);
                await window.api.post('/api/v1/e2ee/public-key/', {
                    public_key: pubKeyStr,
                    key_version: 1
                });
            } catch (e) {
                // Ignore if already published
            }
        },

        /**
         * Generate ECDH P-256 key pair
         */
        generateKeys: async function (username) {
            const user = username || this.currentUser;
            const keyPair = await window.crypto.subtle.generateKey(
                { name: 'ECDH', namedCurve: 'P-256' },
                true, // extractable for secure passphrase backup export
                ['deriveKey', 'deriveBits']
            );

            this.privateKey = keyPair.privateKey;
            this.publicKeyJwk = await window.crypto.subtle.exportKey('jwk', keyPair.publicKey);

            await setStoredItem(`priv_${user}`, this.privateKey);
            await setStoredItem(`pub_${user}`, this.publicKeyJwk);

            return keyPair;
        },

        /**
         * Fetch peer's public key from the backend and import it as a CryptoKey
         */
        getPeerPublicKey: async function (peerUsername) {
            const cacheKey = `peer_pub_${peerUsername}`;
            const cachedJwk = await getStoredItem(cacheKey);

            let jwk = cachedJwk;
            if (!jwk) {
                const resp = await window.api.get(`/api/v1/e2ee/public-key/${encodeURIComponent(peerUsername)}/`);
                try {
                    jwk = JSON.parse(resp.public_key);
                } catch (e) {
                    jwk = resp.public_key;
                }
                await setStoredItem(cacheKey, jwk);
            }

            return await window.crypto.subtle.importKey(
                'jwk',
                jwk,
                { name: 'ECDH', namedCurve: 'P-256' },
                true,
                []
            );
        },

        /**
         * Derive an AES-GCM-256 key from ECDH shared secret
         */
        deriveSharedKey: async function (peerUsername) {
            if (sharedKeyCache[peerUsername]) {
                return sharedKeyCache[peerUsername];
            }

            if (!this.privateKey) {
                const priv = await getStoredItem(`priv_${this.currentUser}`);
                if (!priv) throw new Error('Local private key missing.');
                this.privateKey = priv;
            }

            const peerPubKey = await this.getPeerPublicKey(peerUsername);

            const sharedKey = await window.crypto.subtle.deriveKey(
                { name: 'ECDH', public: peerPubKey },
                this.privateKey,
                { name: 'AES-GCM', length: 256 },
                false,
                ['encrypt', 'decrypt']
            );

            sharedKeyCache[peerUsername] = sharedKey;
            return sharedKey;
        },

        /**
         * Encrypt plaintext string using derived shared key and 12-byte IV
         */
        encrypt: async function (peerUsername, text) {
            const key = await this.deriveSharedKey(peerUsername);
            const iv = window.crypto.getRandomValues(new Uint8Array(12));
            const enc = new TextEncoder();
            const data = enc.encode(text);

            const ciphertextBuf = await window.crypto.subtle.encrypt(
                { name: 'AES-GCM', iv: iv },
                key,
                data
            );

            return {
                ciphertext: bufferToBase64(ciphertextBuf),
                iv: bufferToBase64(iv),
                key_version: 1,
                is_encrypted: true
            };
        },

        /**
         * Decrypt base64 ciphertext using peer's shared key and base64 IV
         */
        decrypt: async function (peerUsername, ciphertextB64, ivB64) {
            try {
                const key = await this.deriveSharedKey(peerUsername);
                const ciphertext = base64ToBuffer(ciphertextB64);
                const iv = base64ToBuffer(ivB64);

                const decryptedBuf = await window.crypto.subtle.decrypt(
                    { name: 'AES-GCM', iv: new Uint8Array(iv) },
                    key,
                    ciphertext
                );

                const dec = new TextDecoder();
                return dec.decode(decryptedBuf);
            } catch (err) {
                throw new Error('Cannot decrypt (key missing)');
            }
        },

        /**
         * Compute 6-block 5-digit safety number from sorted public keys
         */
        computeSafetyNumber: async function (peerUsername) {
            if (!this.publicKeyJwk) {
                this.publicKeyJwk = await getStoredItem(`pub_${this.currentUser}`);
            }

            const myJwkStr = JSON.stringify(this.publicKeyJwk);
            let peerJwk = await getStoredItem(`peer_pub_${peerUsername}`);
            if (!peerJwk) {
                const resp = await window.api.get(`/api/v1/e2ee/public-key/${encodeURIComponent(peerUsername)}/`);
                peerJwk = typeof resp.public_key === 'string' ? JSON.parse(resp.public_key) : resp.public_key;
                await setStoredItem(`peer_pub_${peerUsername}`, peerJwk);
            }
            const peerJwkStr = JSON.stringify(peerJwk);

            // Canonical sorted representation
            const combined = [myJwkStr, peerJwkStr].sort().join('::');
            const enc = new TextEncoder();
            const hashBuf = await window.crypto.subtle.digest('SHA-256', enc.encode(combined));
            const hashBytes = new Uint8Array(hashBuf);

            // Group into 6 blocks of 5 digits
            const blocks = [];
            for (let i = 0; i < 6; i++) {
                const num = ((hashBytes[i * 4] << 24) |
                             (hashBytes[i * 4 + 1] << 16) |
                             (hashBytes[i * 4 + 2] << 8) |
                             hashBytes[i * 4 + 3]) >>> 0;
                const blockStr = String((num % 90000) + 10000);
                blocks.push(blockStr);
            }

            return blocks;
        },

        isVerified: function (peerUsername) {
            return localStorage.getItem(`postal_verified_${peerUsername}`) === 'true';
        },

        verifyFingerprint: function (peerUsername, verified) {
            if (verified) {
                localStorage.setItem(`postal_verified_${peerUsername}`, 'true');
            } else {
                localStorage.removeItem(`postal_verified_${peerUsername}`);
            }
            return Promise.resolve({ status: 'verified', username: peerUsername, verified: verified });
        },

        /**
         * Export private key wrapped with passphrase (PBKDF2 + AES-GCM)
         */
        backupKeys: async function (passphrase) {
            if (!passphrase || passphrase.length < 6) {
                throw new Error('Passphrase must be at least 6 characters.');
            }

            if (!this.privateKey) {
                this.privateKey = await getStoredItem(`priv_${this.currentUser}`);
            }

            const privJwk = await window.crypto.subtle.exportKey('jwk', this.privateKey);
            const enc = new TextEncoder();
            const privBytes = enc.encode(JSON.stringify(privJwk));

            // Derive wrapping key using PBKDF2
            const salt = window.crypto.getRandomValues(new Uint8Array(16));
            const passKey = await window.crypto.subtle.importKey(
                'raw',
                enc.encode(passphrase),
                { name: 'PBKDF2' },
                false,
                ['deriveKey']
            );

            const wrapKey = await window.crypto.subtle.deriveKey(
                {
                    name: 'PBKDF2',
                    salt: salt,
                    iterations: 100000,
                    hash: 'SHA-256'
                },
                passKey,
                { name: 'AES-GCM', length: 256 },
                false,
                ['encrypt']
            );

            const iv = window.crypto.getRandomValues(new Uint8Array(12));
            const encryptedKeyBundle = await window.crypto.subtle.encrypt(
                { name: 'AES-GCM', iv: iv },
                wrapKey,
                privBytes
            );

            const backupObj = {
                format: 'postal-e2ee-key-backup-v1',
                version: 1,
                username: this.currentUser,
                salt: bufferToBase64(salt),
                iv: bufferToBase64(iv),
                bundle: bufferToBase64(encryptedKeyBundle),
                created_at: new Date().toISOString()
            };

            const jsonStr = JSON.stringify(backupObj, null, 2);
            const blob = new Blob([jsonStr], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `postal_keys_${this.currentUser}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            return backupObj;
        },

        /**
         * Restore private key from backup JSON and passphrase
         */
        restoreKeys: async function (backupJsonStr, passphrase) {
            let backupObj;
            try {
                backupObj = JSON.parse(backupJsonStr);
            } catch (e) {
                throw new Error('Invalid JSON backup file.');
            }

            if (backupObj.format !== 'postal-e2ee-key-backup-v1' || !backupObj.salt || !backupObj.iv || !backupObj.bundle) {
                throw new Error('Unsupported or corrupted key backup format.');
            }

            const salt = base64ToBuffer(backupObj.salt);
            const iv = base64ToBuffer(backupObj.iv);
            const bundle = base64ToBuffer(backupObj.bundle);

            const enc = new TextEncoder();
            const passKey = await window.crypto.subtle.importKey(
                'raw',
                enc.encode(passphrase),
                { name: 'PBKDF2' },
                false,
                ['deriveKey']
            );

            const wrapKey = await window.crypto.subtle.deriveKey(
                {
                    name: 'PBKDF2',
                    salt: new Uint8Array(salt),
                    iterations: 100000,
                    hash: 'SHA-256'
                },
                passKey,
                { name: 'AES-GCM', length: 256 },
                false,
                ['decrypt']
            );

            let decryptedBytes;
            try {
                decryptedBytes = await window.crypto.subtle.decrypt(
                    { name: 'AES-GCM', iv: new Uint8Array(iv) },
                    wrapKey,
                    bundle
                );
            } catch (e) {
                throw new Error('Incorrect passphrase or corrupted backup.');
            }

            const dec = new TextDecoder();
            const privJwk = JSON.parse(dec.decode(decryptedBytes));

            // Import restored private key
            const restoredPrivKey = await window.crypto.subtle.importKey(
                'jwk',
                privJwk,
                { name: 'ECDH', namedCurve: 'P-256' },
                true,
                ['deriveKey', 'deriveBits']
            );

            this.privateKey = restoredPrivKey;
            await setStoredItem(`priv_${this.currentUser}`, this.privateKey);

            // Clear cache
            for (let k in sharedKeyCache) delete sharedKeyCache[k];

            return { status: 'restored', username: this.currentUser };
        }
    };

    window.E2EE = E2EE;

})(window);
