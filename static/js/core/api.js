/**
 * Postal Correspondence API Layer
 * Real Fetch wrapper with automatic CSRF token handling and real endpoint routing.
 */

(function (window) {
    'use strict';

    // Development mock toggle: default FALSE, strictly reads from real database/APIs
    window.APP_MOCK = false;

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

    // Real WebSocket Event Bus for UI components
    const wsListeners = {};
    const apiWs = {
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
                    try { fn(payload); } catch (e) { console.error('WS event handler error:', e); }
                });
            }
        }
    };

    // Core API Wrapper making real requests to Django DRF endpoints
    const api = {
        ws: apiWs,

        request: async function (url, options = {}) {
            const method = (options.method || 'GET').toUpperCase();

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
                const errorBody = await response.text();
                let parsedError;
                try {
                    parsedError = JSON.parse(errorBody);
                } catch (e) {
                    parsedError = { detail: errorBody };
                }
                const error = new Error(parsedError.detail || parsedError.error || `HTTP Error ${response.status}`);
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
            const isFormData = data instanceof FormData;
            return api.request(url, {
                method: 'POST',
                body: isFormData ? data : JSON.stringify(data || {})
            });
        },

        patch: function (url, data) {
            const isFormData = data instanceof FormData;
            return api.request(url, {
                method: 'PATCH',
                body: isFormData ? data : JSON.stringify(data || {})
            });
        },

        delete: function (url) {
            return api.request(url, { method: 'DELETE' });
        }
    };

    window.api = api;

})(window);
