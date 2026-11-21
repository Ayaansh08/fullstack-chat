/**
 * Postal Correspondence API Layer & Mock Fixture Router
 * Stack: Django + DRF + Channels, jQuery/Vanilla Fetch
 */

(function (window) {
    'use strict';

    window.APP_MOCK = true;

    // Local in-memory state overrides for mock interactivity
    const mockState = {
        friends: null,
        requests: null,
        profile: null,
        stories: null,
        unread: null,
        push: null,
        dashboard: null,
        verifiedContacts: JSON.parse(localStorage.getItem('postal_verified_contacts') || '{}')
    };

    function getCookie(name) {
        let cookieValue = null;
        if (document.cookie && document.cookie !== '') {
            const cookies = document.cookie.split(';');
            for (let i = 0; i < cookies.length; i++) {
                const cookie = cookies[i].trim();
                if (cookie.substring(0, name.length + 1) === (name + '=')) {
                    cookieValue = decodeURIComponent(cookie.substring(name.length + 1));
                    break;
                }
            }
        }
        return cookieValue;
    }

    function getCsrfToken() {
        if (typeof window.csrfToken !== 'undefined' && window.csrfToken) {
            return window.csrfToken;
        }
        return getCookie('csrftoken') || '';
    }

    // Mock WebSocket Event Bus
    const wsListeners = {};
    const mockWs = {
        on: function (event, handler) {
            if (!wsListeners[event]) wsListeners[event] = [];
            wsListeners[event].push(handler);
        },
        off: function (event, handler) {
            if (!wsListeners[event]) return;
            wsListeners[event] = wsListeners[event].filter(h => h !== handler);
        },
        emit: function (event, payload) {
            if (wsListeners[event]) {
                wsListeners[event].forEach(fn => {
                    try { fn(payload); } catch (e) { console.error('WS event error:', e); }
                });
            }
        }
    };

    // Client-side E2EE Stub
    const E2EE = {
        generateFingerprint: function (userA, userB) {
            const seedStr = [userA, userB].sort().join(':');
            let h = 0x811c9dc5;
            for (let i = 0; i < seedStr.length; i++) {
                h ^= seedStr.charCodeAt(i);
                h = Math.imul(h, 0x01000193);
            }
            const blocks = [];
            for (let b = 0; b < 6; b++) {
                h = Math.imul(h ^ (b * 0x5bd1e995), 0x01000193);
                const blockNum = Math.abs(h % 90000) + 10000;
                blocks.push(blockNum.toString());
            }
            return blocks.join(' ');
        },

        getPublicKey: async function (username) {
            const res = await api.get('/api/v1/e2ee/public-key/', { username });
            const isVer = E2EE.isVerified(username);
            return {
                ...res,
                is_verified: isVer !== null ? isVer : res.is_verified
            };
        },

        isVerified: function (username) {
            if (mockState.verifiedContacts[username] !== undefined) {
                return mockState.verifiedContacts[username];
            }
            return null;
        },

        verifyFingerprint: function (username, verified = true) {
            mockState.verifiedContacts[username] = verified;
            localStorage.setItem('postal_verified_contacts', JSON.stringify(mockState.verifiedContacts));
            return Promise.resolve({ status: 'verified', username: username, verified: verified });
        },

        backupKeys: function (passphrase) {
            if (!passphrase || passphrase.length < 6) {
                return Promise.reject(new Error('Passphrase must be at least 6 characters'));
            }
            const backupPayload = {
                format: 'postal-paper-envelope-e2ee-v1',
                version: 1,
                created_at: new Date().toISOString(),
                user: window.currentUser || 'current_user',
                encrypted_key_bundle: btoa('FAKE_ENCRYPTED_KEY_BUNDLE_' + passphrase + '_' + Date.now()),
                checksum: 'sha256-stub-' + Math.random().toString(36).substring(2, 10)
            };
            const jsonStr = JSON.stringify(backupPayload, null, 2);
            const blob = new Blob([jsonStr], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `postal_dispatch_key_backup_${backupPayload.user}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            return Promise.resolve(backupPayload);
        },

        restoreKeys: function (fileContent, passphrase) {
            return new Promise((resolve, reject) => {
                try {
                    const parsed = JSON.parse(fileContent);
                    if (!parsed.encrypted_key_bundle || !parsed.format) {
                        return reject(new Error('Invalid key backup file format.'));
                    }
                    if (!passphrase || passphrase.length < 6) {
                        return reject(new Error('Incorrect or invalid passphrase.'));
                    }
                    setTimeout(() => {
                        resolve({
                            status: 'restored',
                            user: parsed.user || 'restored_user',
                            keys_count: 2
                        });
                    }, 350);
                } catch (err) {
                    reject(new Error('Malformed backup JSON: ' + err.message));
                }
            });
        }
    };
    window.E2EE = E2EE;

    // Mock Dispatcher Helper
    async function handleMockRequest(method, url, data) {
        const cleanUrl = url.split('?')[0].replace(/\/+$/, '');
        const params = new URLSearchParams(url.includes('?') ? url.split('?')[1] : '');

        // 1. Friends
        if (cleanUrl === '/api/v1/accounts/friends') {
            if (method === 'GET') {
                if (!mockState.friends) {
                    const r = await fetch('/static/js/core/mock/friends.json');
                    mockState.friends = await r.json();
                }
                // sync verified status with E2EE
                return mockState.friends.map(f => ({
                    ...f,
                    is_verified: mockState.verifiedContacts[f.username] !== undefined ? mockState.verifiedContacts[f.username] : f.is_verified
                }));
            }
        }
        if (cleanUrl.startsWith('/api/v1/accounts/friends/') && method === 'DELETE') {
            const parts = cleanUrl.split('/');
            const username = parts[parts.length - 1];
            if (mockState.friends) {
                mockState.friends = mockState.friends.filter(f => f.username !== username);
            }
            return { status: 'unfriended', username: username };
        }

        // 2. Requests
        if (cleanUrl === '/api/v1/accounts/requests') {
            if (method === 'GET') {
                if (!mockState.requests) {
                    const r = await fetch('/static/js/core/mock/requests.json');
                    mockState.requests = await r.json();
                }
                return mockState.requests;
            }
            if (method === 'POST') {
                const newReq = {
                    id: Date.now(),
                    recipient: {
                        username: data.username,
                        display_name: data.username.replace(/_/g, ' '),
                        bio: 'Letter correspondent candidate'
                    },
                    created_at: 'Just now',
                    status: 'pending'
                };
                if (!mockState.requests) {
                    const r = await fetch('/static/js/core/mock/requests.json');
                    mockState.requests = await r.json();
                }
                mockState.requests.outgoing.unshift(newReq);
                return { status: 'requested', request: newReq };
            }
        }
        if (cleanUrl.match(/\/api\/v1\/accounts\/requests\/\d+\/accept/)) {
            const reqId = parseInt(cleanUrl.split('/')[5], 10);
            if (mockState.requests) {
                const found = mockState.requests.incoming.find(r => r.id === reqId);
                if (found) {
                    mockState.requests.incoming = mockState.requests.incoming.filter(r => r.id !== reqId);
                    if (mockState.friends) {
                        mockState.friends.push({
                            id: found.id,
                            username: found.user.username,
                            display_name: found.user.display_name,
                            avatar_url: found.user.avatar_url || '',
                            bio: found.user.bio,
                            status: 'Available',
                            custom_status: 'Newly accepted correspondent',
                            last_seen: 'Just now',
                            unread_count: 0,
                            fingerprint: E2EE.generateFingerprint('self', found.user.username),
                            is_verified: false
                        });
                    }
                }
            }
            return { status: 'accepted', id: reqId };
        }
        if (cleanUrl.match(/\/api\/v1\/accounts\/requests\/\d+\/decline/)) {
            const reqId = parseInt(cleanUrl.split('/')[5], 10);
            if (mockState.requests) {
                mockState.requests.incoming = mockState.requests.incoming.filter(r => r.id !== reqId);
            }
            return { status: 'declined', id: reqId };
        }
        if (cleanUrl.match(/\/api\/v1\/accounts\/requests\/\d+$/) && method === 'DELETE') {
            const reqId = parseInt(cleanUrl.split('/')[5], 10);
            if (mockState.requests) {
                mockState.requests.outgoing = mockState.requests.outgoing.filter(r => r.id !== reqId);
            }
            return { status: 'cancelled', id: reqId };
        }

        // 3. Search
        if (cleanUrl === '/api/v1/accounts/search') {
            const q = (params.get('q') || '').toLowerCase();
            const r = await fetch('/static/js/core/mock/search.json');
            const list = await r.json();
            if (!q) return list;
            return list.filter(item =>
                item.username.toLowerCase().includes(q) ||
                item.display_name.toLowerCase().includes(q) ||
                (item.bio && item.bio.toLowerCase().includes(q))
            );
        }

        // 4. Profile
        if (cleanUrl === '/api/v1/accounts/profile') {
            if (method === 'GET') {
                if (!mockState.profile) {
                    const r = await fetch('/static/js/core/mock/profile.json');
                    mockState.profile = await r.json();
                    if (window.currentUser) {
                        mockState.profile.username = window.currentUser;
                    }
                }
                return mockState.profile;
            }
            if (method === 'PATCH' || method === 'POST') {
                if (!mockState.profile) {
                    const r = await fetch('/static/js/core/mock/profile.json');
                    mockState.profile = await r.json();
                }
                mockState.profile = { ...mockState.profile, ...data };
                return mockState.profile;
            }
        }

        // 5. Stories
        if (cleanUrl === '/api/v1/stories') {
            if (method === 'GET') {
                if (!mockState.stories) {
                    const r = await fetch('/static/js/core/mock/stories.json');
                    mockState.stories = await r.json();
                }
                return mockState.stories;
            }
            if (method === 'POST') {
                if (!mockState.stories) {
                    const r = await fetch('/static/js/core/mock/stories.json');
                    mockState.stories = await r.json();
                }
                const selfStory = mockState.stories.find(s => s.is_self) || mockState.stories[0];
                const newItem = {
                    id: Date.now(),
                    type: data.type || 'text',
                    text: data.text || '',
                    bg_color: data.bg_color || '#2F4A3A',
                    media_url: data.media_data || '',
                    caption: data.caption || 'New Dispatch',
                    created_at: 'Just now',
                    expires_at: 'in 24h',
                    viewers_count: 0,
                    viewers: []
                };
                selfStory.items.unshift(newItem);
                return newItem;
            }
        }
        if (cleanUrl.match(/\/api\/v1\/stories\/\d+$/) && method === 'DELETE') {
            const storyId = parseInt(cleanUrl.split('/')[4], 10);
            if (mockState.stories) {
                mockState.stories.forEach(group => {
                    group.items = group.items.filter(item => item.id !== storyId);
                });
            }
            return { status: 'deleted', id: storyId };
        }

        // 6. E2EE Public Key
        if (cleanUrl === '/api/v1/e2ee/public-key') {
            const targetUser = params.get('username') || 'default';
            const r = await fetch('/static/js/core/mock/e2ee_public_key.json');
            const keys = await r.json();
            const result = keys[targetUser] || {
                ...keys['default'],
                username: targetUser,
                fingerprint: E2EE.generateFingerprint('self', targetUser),
                safety_number_blocks: E2EE.generateFingerprint('self', targetUser).split(' ')
            };
            return result;
        }

        // 7. Unread
        if (cleanUrl === '/api/v1/platform/unread') {
            if (!mockState.unread) {
                const r = await fetch('/static/js/core/mock/unread.json');
                mockState.unread = await r.json();
            }
            return mockState.unread;
        }
        if (cleanUrl === '/api/v1/platform/unread/mark-read' && method === 'POST') {
            if (!mockState.unread) {
                const r = await fetch('/static/js/core/mock/unread.json');
                mockState.unread = await r.json();
            }
            const username = data ? data.username : null;
            if (username && mockState.unread.conversations[username]) {
                const sub = mockState.unread.conversations[username];
                mockState.unread.conversations[username] = 0;
                mockState.unread.total_unread = Math.max(0, mockState.unread.total_unread - sub);
            }
            return mockState.unread;
        }

        // 8. Push
        if (cleanUrl === '/api/v1/platform/push') {
            if (method === 'GET') {
                if (!mockState.push) {
                    const r = await fetch('/static/js/core/mock/push.json');
                    mockState.push = await r.json();
                }
                return mockState.push;
            }
            if (method === 'POST') {
                mockState.push = { ...mockState.push, ...data };
                return mockState.push;
            }
        }

        // 9. Dashboard
        if (cleanUrl === '/api/v1/dashboard') {
            if (!mockState.dashboard) {
                const r = await fetch('/static/js/core/mock/dashboard.json');
                mockState.dashboard = await r.json();
            }
            return mockState.dashboard;
        }

        throw new Error('Endpoint not mocked: ' + url);
    }

    // Core API Wrapper
    const api = {
        ws: mockWs,

        request: async function (url, options = {}) {
            const method = (options.method || 'GET').toUpperCase();
            const isMockEndpoint = url.startsWith('/api/v1/accounts/') ||
                                  url.startsWith('/api/v1/stories') ||
                                  url.startsWith('/api/v1/e2ee/') ||
                                  url.startsWith('/api/v1/platform/') ||
                                  url.startsWith('/api/v1/dashboard');

            if (window.APP_MOCK && isMockEndpoint) {
                try {
                    return await handleMockRequest(method, url, options.body ? JSON.parse(options.body) : null);
                } catch (err) {
                    console.warn('[Postal Mock Router] Fallback on error:', err);
                }
            }

            // Real backend request
            const headers = {
                'X-Requested-With': 'XMLHttpRequest',
                ...(options.headers || {})
            };

            if (method !== 'GET' && method !== 'HEAD') {
                headers['X-CSRFToken'] = getCsrfToken();
                if (!headers['Content-Type'] && !(options.body instanceof FormData)) {
                    headers['Content-Type'] = 'application/json';
                }
            }

            const fetchOptions = {
                ...options,
                method,
                headers
            };

            const response = await fetch(url, fetchOptions);

            if (!response.ok) {
                if (window.APP_MOCK && isMockEndpoint) {
                    return await handleMockRequest(method, url, options.body ? JSON.parse(options.body) : null);
                }
                const errorBody = await response.text();
                let parsedError;
                try {
                    parsedError = JSON.parse(errorBody);
                } catch (e) {
                    parsedError = { detail: errorBody };
                }
                const error = new Error(parsedError.detail || `HTTP Error ${response.status}`);
                error.status = response.status;
                error.data = parsedError;
                throw error;
            }

            if (response.status === 204) {
                return null;
            }

            return await response.json();
        },

        get: function (url, params) {
            let fullUrl = url;
            if (params) {
                const query = new URLSearchParams(params).toString();
                fullUrl += (url.includes('?') ? '&' : '?') + query;
            }
            return api.request(fullUrl, { method: 'GET' });
        },

        post: function (url, data) {
            return api.request(url, {
                method: 'POST',
                body: JSON.stringify(data || {})
            });
        },

        patch: function (url, data) {
            return api.request(url, {
                method: 'PATCH',
                body: JSON.stringify(data || {})
            });
        },

        delete: function (url) {
            return api.request(url, { method: 'DELETE' });
        }
    };

    window.api = api;

})(window);
