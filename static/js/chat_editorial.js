/**
 * Mist & Citron — Chat Application Controller
 */
(function (window, $) {
    'use strict';

    const App = {
        activeTab: 'conversations',
        activeStoryGroup: null,
        activeStoryIndex: 0,
        storyTimer: null,
        storyPaused: false,
        storyProgress: 0,
        unreadData: { total_unread: 0, conversations: {} },
        personalSocket: null,
        lastMessageMeta: null,
        lastDayKey: null
    };

    function safeGetStorage(key) {
        try { return localStorage.getItem(key); } catch (e) { return null; }
    }

    function safeSetStorage(key, val) {
        try { localStorage.setItem(key, val); } catch (e) {}
    }

    function formatShortTime(isoStr) {
        if (!isoStr) return '';
        const d = new Date(isoStr);
        if (isNaN(d.getTime())) return '';
        const now = new Date();
        if (d.toDateString() === now.toDateString()) {
            return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        }
        return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    }

    function formatDayLabel(d) {
        const now = new Date();
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        const diffDays = Math.round((today - target) / 86400000);
        if (diffDays === 0) return 'Today';
        if (diffDays === 1) return 'Yesterday';
        return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
    }

    // -------------------------------------------------------------------------
    // 1. Personal WebSocket
    // -------------------------------------------------------------------------
    function initPersonalWebSocket() {
        if (!window.currentUser) return;
        const wsScheme = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
        const wsUrl = `${wsScheme}${window.location.host}/ws/`;

        try {
            App.personalSocket = new WebSocket(wsUrl);
            App.personalSocket.onmessage = function (e) {
                try {
                    const data = JSON.parse(e.data);
                    if (data.event === 'friend.request') {
                        loadRequests();
                    } else if (data.event === 'friend.accepted') {
                        loadFriends();
                        loadRequests();
                        if (typeof window.loadConversations === 'function') window.loadConversations();
                    } else if (data.event === 'story.new') {
                        loadStories();
                    } else if (data.event === 'unread.update') {
                        fetchUnreadCounts();
                    } else if (data.message) {
                        fetchUnreadCounts();
                        if (typeof window.fetchAndAppendMessage === 'function') {
                            window.fetchAndAppendMessage(data.message);
                        }
                    }
                } catch (err) {
                    console.error('Error handling WS event:', err);
                }
            };
            App.personalSocket.onclose = function () {
                setTimeout(initPersonalWebSocket, 3000);
            };
        } catch (e) {
            console.warn('Personal WS init error:', e);
        }
    }

    // -------------------------------------------------------------------------
    // 2. Theme Management
    // -------------------------------------------------------------------------
    function updateThemeIcon() {
        const theme = document.documentElement.getAttribute('data-theme') || 'light';
        const iconId = theme === 'dark' ? '#i-sun' : '#i-moon';
        $('#theme-icon use').attr('href', iconId);
    }

    function initTheme() {
        updateThemeIcon();
        $('#theme-toggle-btn').on('click', function () {
            const current = document.documentElement.getAttribute('data-theme') || 'light';
            const next = current === 'dark' ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', next);
            safeSetStorage('app_theme', next);
            updateThemeIcon();
        });
    }

    // -------------------------------------------------------------------------
    // 3. Unread Counts & Favicon
    // -------------------------------------------------------------------------
    function updateFaviconAndTitle(totalUnread) {
        App.unreadData.total_unread = totalUnread;
        document.title = totalUnread > 0 ? `(${totalUnread}) Chats` : 'Chats';

        try {
            const canvas = document.createElement('canvas');
            canvas.width = 32;
            canvas.height = 32;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#D6F23D';
            ctx.beginPath();
            ctx.roundRect(2, 2, 28, 28, 9);
            ctx.fill();
            ctx.fillStyle = '#0F1413';
            ctx.fillRect(9, 11, 14, 9);
            if (totalUnread > 0) {
                ctx.fillStyle = '#FF5A4E';
                ctx.beginPath();
                ctx.arc(25, 7, 5, 0, Math.PI * 2);
                ctx.fill();
            }
            let link = document.querySelector("link[rel*='icon']");
            if (!link) {
                link = document.createElement('link');
                link.rel = 'icon';
                document.head.appendChild(link);
            }
            link.href = canvas.toDataURL('image/png');
        } catch (e) {}
    }

    async function fetchUnreadCounts() {
        try {
            const data = await window.api.get('/api/v1/platform/unread/');
            App.unreadData = data;
            updateFaviconAndTitle(data.total_unread || 0);
            renderUnreadBadges();
        } catch (e) {}
    }

    function renderUnreadBadges() {
        $('#conversation-list .list-row').each(function () {
            const username = $(this).data('username');
            const count = (App.unreadData.conversations && App.unreadData.conversations[username]) || 0;
            $(this).toggleClass('is-unread', count > 0);
            const bottom = $(this).find('.list-row-bottom');
            bottom.find('.unread-pill').remove();
            if (count > 0) {
                bottom.append(`<span class="unread-pill" title="${count} unread">${count}</span>`);
            }
        });
    }

    // -------------------------------------------------------------------------
    // 4. Rail Navigation & Popover
    // -------------------------------------------------------------------------
    function initRailNavigation() {
        $('.rail-item[data-nav], .mobile-nav-btn[data-nav]').on('click', function () {
            const target = $(this).data('nav');
            $('.rail-item[data-nav], .mobile-nav-btn[data-nav]').removeClass('active');
            $(`.rail-item[data-nav="${target}"], .mobile-nav-btn[data-nav="${target}"]`).addClass('active');

            if (target === 'conversations') {
                $('#app-shell-root').removeClass('mobile-in-chat');
                switchListTab('conversations');
            } else if (target === 'contacts') {
                $('#app-shell-root').removeClass('mobile-in-chat');
                switchListTab('friends');
            } else if (target === 'stories') {
                $('#modal-create-story').addClass('show');
            } else if (target === 'settings') {
                $('#modal-settings').addClass('show');
            }
        });

        $('#mobile-back-to-list').on('click', function () {
            $('#app-shell-root').removeClass('mobile-in-chat');
        });

        $('#btn-rail-user-menu').on('click', function (e) {
            e.stopPropagation();
            const menu = $('#rail-user-popover');
            const open = !menu.hasClass('is-open');
            menu.toggleClass('is-open', open);
            $(this).attr('aria-expanded', open ? 'true' : 'false');
        });

        $(document).on('click', function (e) {
            if (!$(e.target).closest('.rail-user-wrap').length) {
                $('#rail-user-popover').removeClass('is-open');
                $('#btn-rail-user-menu').attr('aria-expanded', 'false');
            }
            if (!$(e.target).closest('.drawer-header-actions').length) {
                $('#details-overflow-menu').removeClass('is-open');
                $('#btn-details-more').attr('aria-expanded', 'false');
            }
        });
    }

    function switchListTab(tabName) {
        App.activeTab = tabName;
        $('.tab-btn[data-tab]').removeClass('active').attr('aria-selected', 'false');
        $(`.tab-btn[data-tab="${tabName}"]`).addClass('active').attr('aria-selected', 'true');

        $('.tab-pane').removeClass('active').hide();
        $(`#tab-pane-${tabName}`).addClass('active').show();

        if (tabName === 'conversations' && typeof window.loadConversations === 'function') {
            window.loadConversations();
        } else if (tabName === 'friends') {
            loadFriends();
        } else if (tabName === 'requests') {
            loadRequests();
        } else if (tabName === 'search') {
            $('#search-people-input').focus();
        }
    }

    // -------------------------------------------------------------------------
    // 5. People (Friends, Requests, Search)
    // -------------------------------------------------------------------------
    async function loadFriends() {
        const container = $('#friends-list-container');
        container.html('<div style="padding: 16px 24px;"><span class="fx-shiny-text" style="font-size: 14px;">Loading...</span></div>');

        try {
            const friends = await window.api.get('/api/v1/accounts/friends/');
            if (!friends || friends.length === 0) {
                container.html(`
                    <div class="empty-inline-state">
                        <div class="display-heading display-24">No friends yet</div>
                        <p>Find someone to start a conversation.</p>
                        <button type="button" class="btn-ui btn-ui-primary btn-ui-sm" id="btn-friends-empty-find">Find people</button>
                    </div>
                `);
                $('#btn-friends-empty-find').on('click', () => switchListTab('search'));
                return;
            }

            let html = '';
            friends.forEach((f) => {
                const name = f.display_name || f.username;
                const initials = name.substring(0, 2).toUpperCase();
                const avatarHtml = f.avatar_url
                    ? `<img src="${escapeHtml(f.avatar_url)}" alt="${escapeHtml(name)}">`
                    : escapeHtml(initials);

                html += `
                    <div class="list-row friend-row" data-username="${escapeHtml(f.username)}">
                        <div class="avatar">${avatarHtml}</div>
                        <div class="list-row-main">
                            <div class="list-row-name">${escapeHtml(name)}</div>
                            <div class="list-row-preview">Friend</div>
                        </div>
                        <button type="button" class="icon-btn icon-btn-sm btn-message-friend" data-username="${escapeHtml(f.username)}" title="Message ${escapeHtml(name)}" aria-label="Message ${escapeHtml(name)}">
                            <svg class="icon icon-sm"><use href="#i-chat"></use></svg>
                        </button>
                    </div>
                `;
            });
            container.html(html);
            if (window.FX && window.FX.applyListEnter) {
                window.FX.applyListEnter(container[0], '.list-row');
            }

            container.find('.friend-row').on('click', function (e) {
                const username = $(this).data('username');
                if ($(e.target).closest('.btn-message-friend').length) {
                    window.selectConversation(username);
                    return;
                }
                showOtherUserProfile(username);
            });
        } catch (err) {
            container.html(`
                <div class="empty-inline-state">
                    <p class="text-alert">Unable to load friends.</p>
                    <button type="button" class="btn-ui btn-ui-sm" id="retry-friends-btn">Try again</button>
                </div>
            `);
            $('#retry-friends-btn').on('click', loadFriends);
        }
    }

    async function loadRequests() {
        const incContainer = $('#incoming-requests-list');
        const outContainer = $('#outgoing-requests-list');
        incContainer.html('<span class="fx-shiny-text" style="font-size: 14px;">Loading...</span>');
        outContainer.html('');

        try {
            const data = await window.api.get('/api/v1/accounts/requests/');
            const incoming = data.incoming || [];
            const outgoing = data.outgoing || [];

            if (incoming.length > 0) {
                $('#requests-tab-badge').text(incoming.length).show();
            } else {
                $('#requests-tab-badge').hide();
            }

            if (incoming.length === 0) {
                incContainer.html('<p class="text-soft" style="font-size: 14px; margin: 0;">No incoming requests.</p>');
            } else {
                let html = '';
                incoming.forEach((req) => {
                    const name = req.user.display_name || req.user.username;
                    html += `
                        <div class="fp-box" style="margin-bottom: 12px;">
                            <div style="font-weight: 600; margin-bottom: 4px;">${escapeHtml(name)}</div>
                            <p class="text-soft" style="font-size: 14px; margin: 0 0 12px;">${escapeHtml(req.note || 'Sent you a friend request.')}</p>
                            <div style="display: flex; gap: 8px;">
                                <button type="button" class="btn-ui btn-ui-primary btn-ui-sm btn-accept-req" data-id="${req.id}">Accept</button>
                                <button type="button" class="btn-ui btn-ui-sm btn-decline-req" data-id="${req.id}">Decline</button>
                            </div>
                        </div>
                    `;
                });
                incContainer.html(html);
            }

            if (outgoing.length === 0) {
                outContainer.html('<p class="text-soft" style="font-size: 14px; margin: 0;">No sent requests.</p>');
            } else {
                let html = '';
                outgoing.forEach((req) => {
                    const name = req.recipient.display_name || req.recipient.username;
                    html += `
                        <div style="display: flex; align-items: center; justify-content: space-between; padding: 12px 0; border-bottom: 1px solid var(--line);">
                            <div>
                                <div style="font-weight: 500;">${escapeHtml(name)}</div>
                                <div class="text-soft" style="font-size: 12px;">Pending</div>
                            </div>
                            <button type="button" class="btn-ui btn-ui-sm btn-cancel-req" data-id="${req.id}">Cancel</button>
                        </div>
                    `;
                });
                outContainer.html(html);
            }

            incContainer.find('.btn-accept-req').on('click', async function () {
                const id = $(this).data('id');
                $(this).prop('disabled', true).text('Accepting...');
                await window.api.post(`/api/v1/accounts/requests/${id}/accept/`);
                loadRequests();
                loadFriends();
                if (typeof window.loadConversations === 'function') window.loadConversations();
            });

            incContainer.find('.btn-decline-req').on('click', async function () {
                const id = $(this).data('id');
                $(this).prop('disabled', true).text('Declining...');
                await window.api.post(`/api/v1/accounts/requests/${id}/decline/`);
                loadRequests();
            });

            outContainer.find('.btn-cancel-req').on('click', async function () {
                const id = $(this).data('id');
                $(this).prop('disabled', true).text('Cancelling...');
                await window.api.delete(`/api/v1/accounts/requests/${id}/`);
                loadRequests();
            });
        } catch (err) {
            incContainer.html('<p class="text-alert" style="font-size: 14px;">Unable to load requests.</p>');
        }
    }

    let searchTimer = null;
    function initSearch() {
        $('#search-people-input').on('input', function () {
            clearTimeout(searchTimer);
            const query = $(this).val().trim();
            searchTimer = setTimeout(() => performSearch(query), 240);
        });
    }

    async function performSearch(query) {
        const resultsBox = $('#search-results-list');
        if (!query) {
            resultsBox.html('<div class="empty-inline-state"><div class="display-heading display-24">Find people</div><p>Type a name or username to send a friend request.</p></div>');
            return;
        }
        resultsBox.html('<span class="fx-shiny-text" style="font-size: 14px;">Searching...</span>');

        try {
            const list = await window.api.get('/api/v1/accounts/search/', { q: query });
            if (!list || list.length === 0) {
                resultsBox.html('<div class="empty-inline-state"><div class="display-heading display-24">No results</div><p>Try another name or username.</p></div>');
                return;
            }

            let html = '';
            list.forEach((u) => {
                const name = u.display_name || u.username;
                let actionBtn = '';
                if (u.relationship_status === 'friend') {
                    actionBtn = '<span class="text-soft" style="font-size: 12px;">Friend</span>';
                } else if (u.relationship_status === 'incoming_request') {
                    actionBtn = '<span class="text-soft" style="font-size: 12px;">Requested you</span>';
                } else if (u.relationship_status === 'pending_outgoing') {
                    actionBtn = '<span class="text-soft" style="font-size: 12px;">Sent</span>';
                } else {
                    actionBtn = `<button type="button" class="btn-ui btn-ui-primary btn-ui-sm btn-add-contact" data-username="${escapeHtml(u.username)}">Add</button>`;
                }

                html += `
                    <div class="list-row" style="padding-left: 0; padding-right: 0; cursor: default;">
                        <div class="avatar">${escapeHtml(name.substring(0, 2).toUpperCase())}</div>
                        <div class="list-row-main">
                            <div class="list-row-name">${escapeHtml(name)}</div>
                            <div class="list-row-preview">${escapeHtml(u.bio || '@' + u.username)}</div>
                        </div>
                        ${actionBtn}
                    </div>
                `;
            });
            resultsBox.html(html);

            resultsBox.find('.btn-add-contact').on('click', async function () {
                const username = $(this).data('username');
                $(this).prop('disabled', true).text('Sending...');
                await window.api.post('/api/v1/accounts/requests/', { username: username });
                $(this).replaceWith('<span class="text-soft" style="font-size: 12px;">Sent</span>');
            });
        } catch (err) {
            resultsBox.html('<p class="text-alert" style="font-size: 14px;">Search failed.</p>');
        }
    }

    // -------------------------------------------------------------------------
    // 6. Stories
    // -------------------------------------------------------------------------
    async function loadStories() {
        const strip = $('#stories-contact-strip');
        try {
            const storyGroups = await window.api.get('/api/v1/stories/');
            window.STORY_GROUPS = storyGroups || [];

            let html = `
                <button type="button" class="story-tile is-self fx-spotlight" id="card-your-story">
                    <span class="story-tile-frame">
                        <svg class="icon icon-lg"><use href="#i-plus"></use></svg>
                    </span>
                    <span class="story-tile-label">Add story</span>
                </button>
            `;

            (storyGroups || []).forEach((group, gIdx) => {
                if (group.is_self) return;
                const stateClass = group.has_unseen ? 'unseen' : 'seen';
                const latestItem = group.items[0];
                const firstName = (group.user.display_name || group.user.username).split(' ')[0];

                let previewContent = '';
                if (latestItem && latestItem.type === 'text') {
                    previewContent = `
                        <span class="story-tile-inner" style="background-color: ${escapeHtml(latestItem.bg_color || '#141917')}; color: #F1F4F2;">
                            ${escapeHtml(latestItem.text.substring(0, 24))}
                        </span>
                    `;
                } else if (latestItem && latestItem.type === 'image') {
                    previewContent = `
                        <span class="story-tile-inner">
                            <img src="${escapeHtml(latestItem.media_url)}" alt="${escapeHtml(firstName)}">
                        </span>
                    `;
                }

                html += `
                    <button type="button" class="story-tile ${stateClass} fx-spotlight" data-group-index="${gIdx}">
                        <span class="story-tile-frame">${previewContent}</span>
                        <span class="story-tile-label">${escapeHtml(firstName)}</span>
                    </button>
                `;
            });

            strip.html(html);

            $('#card-your-story').on('click', function () {
                const selfGroup = (window.STORY_GROUPS || []).find((g) => g.is_self);
                if (selfGroup && selfGroup.items && selfGroup.items.length > 0) {
                    openStoryViewer(window.STORY_GROUPS.indexOf(selfGroup), 0);
                } else {
                    $('#modal-create-story').addClass('show');
                }
            });

            strip.find('.story-tile:not(#card-your-story)').on('click', function () {
                openStoryViewer($(this).data('group-index'), 0);
            });
        } catch (e) {
            console.error('Failed to load stories:', e);
        }
    }

    function openStoryViewer(groupIndex, itemIndex) {
        App.activeStoryGroup = groupIndex;
        App.activeStoryIndex = itemIndex;
        const group = window.STORY_GROUPS[groupIndex];
        if (!group) return;
        const item = group.items[itemIndex];
        if (!item) return;

        $('#postal-story-viewer').addClass('active');

        let progHtml = '';
        for (let i = 0; i < group.items.length; i++) {
            progHtml += `
                <div class="story-tick-segment" id="story-tick-${i}">
                    <div class="story-tick-fill" style="width: ${i < itemIndex ? '100%' : '0%'}"></div>
                </div>
            `;
        }
        $('#story-progress-strip').html(progHtml);

        $('#story-author-name').text(group.user.display_name || group.user.username);
        $('#story-created-time').text(formatShortTime(item.created_at));

        if (group.is_self) {
            $('#story-owner-controls').css('display', 'flex');
            $('#story-viewer-count-chip').text(`${item.viewers_count || 0} views`);
            $('#story-delete-btn').data('story-id', item.id);
        } else {
            $('#story-owner-controls').hide();
            window.api.post(`/api/v1/stories/${item.id}/view/`).catch(() => {});
        }

        const body = $('#story-viewer-body');
        if (item.type === 'text') {
            body.html(`
                <div style="background-color: ${escapeHtml(item.bg_color || '#141917')}; color: #F1F4F2; padding: 32px; width: 100%; height: 100%; border-radius: 12px; display: flex; flex-direction: column; justify-content: center;">
                    ${item.caption ? `<div style="font-size: 12px; color: #8B9792; margin-bottom: 12px;">${escapeHtml(item.caption)}</div>` : ''}
                    <div class="display-heading display-24" style="color: #F1F4F2; line-height: 1.3;">${escapeHtml(item.text)}</div>
                </div>
            `);
        } else {
            body.html(`
                <div style="width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center;">
                    <img src="${escapeHtml(item.media_url)}" alt="Story" style="max-width: 100%; max-height: 85%; border-radius: 12px;">
                    ${item.caption ? `<p style="margin: 12px 0 0; font-size: 14px; color: #F1F4F2;">${escapeHtml(item.caption)}</p>` : ''}
                </div>
            `);
        }

        group.has_unseen = false;
        $(`.story-tile[data-group-index="${groupIndex}"]`).removeClass('unseen').addClass('seen');
        startStoryProgress();
    }

    function startStoryProgress() {
        clearInterval(App.storyTimer);
        App.storyProgress = 0;
        App.storyPaused = false;
        const duration = 5000;
        const step = 50;
        const currentFill = $(`#story-tick-${App.activeStoryIndex} .story-tick-fill`);

        App.storyTimer = setInterval(() => {
            if (App.storyPaused) return;
            App.storyProgress += (step / duration) * 100;
            currentFill.css('width', `${Math.min(100, App.storyProgress)}%`);
            if (App.storyProgress >= 100) {
                clearInterval(App.storyTimer);
                advanceStory(1);
            }
        }, step);
    }

    function advanceStory(direction) {
        clearInterval(App.storyTimer);
        const group = window.STORY_GROUPS[App.activeStoryGroup];
        if (!group) return;
        const nextIdx = App.activeStoryIndex + direction;

        if (nextIdx >= 0 && nextIdx < group.items.length) {
            openStoryViewer(App.activeStoryGroup, nextIdx);
        } else if (direction > 0 && App.activeStoryGroup + 1 < window.STORY_GROUPS.length) {
            openStoryViewer(App.activeStoryGroup + 1, 0);
        } else if (direction < 0 && App.activeStoryGroup - 1 >= 0) {
            const prevGroup = window.STORY_GROUPS[App.activeStoryGroup - 1];
            openStoryViewer(App.activeStoryGroup - 1, prevGroup.items.length - 1);
        } else {
            closeStoryViewer();
        }
    }

    function closeStoryViewer() {
        clearInterval(App.storyTimer);
        $('#postal-story-viewer').removeClass('active');
    }

    function initStoryControls() {
        $('#story-tap-prev').on('click', () => advanceStory(-1));
        $('#story-tap-next').on('click', () => advanceStory(1));
        $('#story-close-btn').on('click', closeStoryViewer);

        $('#postal-story-viewer').on('mousedown touchstart', function (e) {
            if ($(e.target).closest('#story-close-btn, #story-delete-btn').length) return;
            App.storyPaused = true;
        }).on('mouseup touchend', () => { App.storyPaused = false; });

        $(document).on('keydown', function (e) {
            if ($('#postal-story-viewer').hasClass('active')) {
                if (e.key === 'Escape') closeStoryViewer();
                if (e.key === 'ArrowRight') advanceStory(1);
                if (e.key === 'ArrowLeft') advanceStory(-1);
            }
        });

        $('#story-delete-btn').on('click', async function () {
            const storyId = $(this).data('story-id');
            if (confirm('Delete this story?')) {
                await window.api.delete(`/api/v1/stories/${storyId}/`);
                closeStoryViewer();
                loadStories();
            }
        });

        $('#create-story-type-tabs .tab-btn').on('click', function () {
            $('#create-story-type-tabs .tab-btn').removeClass('active');
            $(this).addClass('active');
            const isImg = $(this).data('type') === 'image';
            $('#story-form-image-pane').toggle(isImg);
            $('#story-form-text-pane').toggle(!isImg);
        });

        $('#story-file-input').on('change', function (e) {
            const file = e.target.files[0];
            if (!file) return;
            if (file.size > 5 * 1024 * 1024) {
                alert('File must be 5 MB or smaller.');
                $(this).val('');
                return;
            }
            const reader = new FileReader();
            reader.onload = (evt) => $('#story-image-preview').attr('src', evt.target.result).show();
            reader.readAsDataURL(file);
        });

        $('#btn-submit-story').on('click', async function () {
            const isImage = $('#tab-story-image').hasClass('active');
            const formData = new FormData();

            if (isImage) {
                const fileInput = document.getElementById('story-file-input');
                if (!fileInput.files[0]) {
                    alert('Select an image file first.');
                    return;
                }
                formData.append('type', 'image');
                formData.append('image', fileInput.files[0]);
                formData.append('caption', $('#story-image-caption').val() || '');
            } else {
                const text = $('#story-text-input').val().trim();
                if (!text) {
                    alert('Enter text for your story.');
                    return;
                }
                formData.append('type', 'text');
                formData.append('text', text);
                formData.append('bg_color', $('#story-bg-color').val() || '#141917');
                formData.append('caption', $('#story-text-caption').val() || '');
            }

            $(this).prop('disabled', true).text('Sharing...');
            try {
                await window.api.post('/api/v1/stories/', formData);
                $('#modal-create-story').removeClass('show');
                $('#story-text-input').val('');
                loadStories();
            } catch (err) {
                alert('Unable to share story.');
            } finally {
                $(this).prop('disabled', false).text('Share story');
            }
        });
    }

    // -------------------------------------------------------------------------
    // 7. Encryption, Safety Fingerprint & Key Backup/Restore
    // -------------------------------------------------------------------------
    function initSealAndE2EE() {
        $('#header-seal-indicator, #btn-open-fp-modal').on('click', openFingerprintModal);

        $('#btn-dismiss-e2ee-banner').on('click', function () {
            safeSetStorage('e2ee_notice_dismissed', '1');
            $('#e2ee-notice-bar').slideUp(140);
        });

        $('#btn-copy-safety-number').on('click', function () {
            const text = $('#customs-safety-number-raw').text();
            if (!text) return;
            navigator.clipboard.writeText(text).then(() => {
                $(this).find('span').text('Copied');
                setTimeout(() => $(this).find('span').text('Copy'), 1800);
            });
        });

        $('#btn-mark-verified').on('click', async function () {
            const username = window.currentRecipient;
            if (!username) return;
            const nextState = !window.E2EE.isVerified(username);
            await window.E2EE.verifyFingerprint(username, nextState);
            updateEncryptionStateUI(username, nextState);
        });

        $('#btn-e2ee-backup').on('click', () => $('#modal-key-backup').addClass('show'));
        $('#btn-e2ee-restore, #btn-drawer-restore-key').on('click', () => $('#modal-key-restore').addClass('show'));

        $('#btn-run-key-backup').on('click', async function () {
            const pass1 = $('#backup-passphrase').val();
            const pass2 = $('#backup-passphrase-confirm').val();
            if (pass1.length < 6) {
                alert('Use at least 6 characters.');
                return;
            }
            if (pass1 !== pass2) {
                alert('Passphrases do not match.');
                return;
            }
            try {
                $(this).prop('disabled', true).text('Exporting...');
                await window.E2EE.backupKeys(pass1);
                $('#modal-key-backup').removeClass('show');
            } catch (err) {
                alert('Backup failed: ' + err.message);
            } finally {
                $(this).prop('disabled', false).text('Export keys');
            }
        });

        $('#btn-run-key-restore').on('click', async function () {
            const fileInput = document.getElementById('restore-file-input');
            const pass = $('#restore-passphrase').val();
            if (!fileInput.files[0]) {
                alert('Choose a backup file.');
                return;
            }
            const reader = new FileReader();
            reader.onload = async function (e) {
                try {
                    await window.E2EE.restoreKeys(e.target.result, pass);
                    $('#modal-key-restore').removeClass('show');
                    if (window.currentRecipient) {
                        window.loadRecentMessages(window.currentRecipient);
                    }
                } catch (err) {
                    alert('Restore failed: ' + err.message);
                }
            };
            reader.readAsText(fileInput.files[0]);
        });
    }

    function updateEncryptionStateUI(username, isVerified) {
        const label = isVerified ? 'Verified' : 'Not verified';
        $('#info-panel-fingerprint-status').text(label);
        $('#customs-status-stamp').text(label);
        $('#btn-mark-verified span').text(isVerified ? 'Unverify' : 'Mark as verified');
        $('#header-seal-indicator').attr('title', isVerified ? 'Encrypted (verified)' : 'Encrypted');
    }

    async function openFingerprintModal() {
        const username = window.currentRecipient;
        if (!username) return;
        $('#modal-customs-fingerprint').addClass('show');
        $('#customs-partner-name').text(username);

        try {
            const blocks = await window.E2EE.computeSafetyNumber(username);
            $('#customs-blocks-grid').html(blocks.map((b) => `<span>${b}</span>`).join(''));
            $('#customs-safety-number-raw').text(blocks.join(' '));
            updateEncryptionStateUI(username, window.E2EE.isVerified(username));
        } catch (err) {
            $('#customs-blocks-grid').html('<span style="grid-column: 1 / -1;">Key not available yet.</span>');
        }
    }

    // -------------------------------------------------------------------------
    // 8. Profile Modals
    // -------------------------------------------------------------------------
    function initProfileModals() {
        $('#btn-open-my-profile').on('click', async function () {
            $('#rail-user-popover').removeClass('is-open');
            $('#modal-profile-edit').addClass('show');
            try {
                const prof = await window.api.get('/api/v1/accounts/profile/');
                $('#profile-edit-name').val(prof.display_name || '');
                $('#profile-edit-bio').val(prof.bio || '');
                $('#profile-edit-status').val(prof.status || 'Available');
                $('#profile-edit-custom-status').val(prof.custom_status || '');
                if (prof.avatar_url) {
                    $('#profile-crop-preview').attr('src', prof.avatar_url).show();
                }
            } catch (e) {}
        });

        $('#avatar-file-input').on('change', function (e) {
            const file = e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = function (evt) {
                const img = new Image();
                img.onload = function () {
                    const canvas = document.createElement('canvas');
                    const size = Math.min(img.width, img.height);
                    canvas.width = 160;
                    canvas.height = 160;
                    const ctx = canvas.getContext('2d');
                    ctx.drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, 160, 160);
                    $('#profile-crop-preview').attr('src', canvas.toDataURL('image/jpeg', 0.9)).show();
                };
                img.src = evt.target.result;
            };
            reader.readAsDataURL(file);
        });

        $('#btn-save-profile').on('click', async function () {
            const formData = new FormData();
            formData.append('display_name', $('#profile-edit-name').val());
            formData.append('bio', $('#profile-edit-bio').val());
            formData.append('status', $('#profile-edit-status').val());
            formData.append('custom_status', $('#profile-edit-custom-status').val());
            const fileInput = document.getElementById('avatar-file-input');
            if (fileInput.files[0]) formData.append('avatar', fileInput.files[0]);

            $(this).prop('disabled', true).text('Saving...');
            try {
                await window.api.patch('/api/v1/accounts/profile/', formData);
                $('#modal-profile-edit').removeClass('show');
            } catch (e) {
                alert('Unable to save profile.');
            } finally {
                $(this).prop('disabled', false).text('Save');
            }
        });
    }

    async function showOtherUserProfile(username) {
        $('#modal-profile-view').addClass('show');
        try {
            const prof = await window.api.get(`/api/v1/accounts/profile/${encodeURIComponent(username)}/`);
            $('#view-profile-name').text(prof.display_name || prof.username);
            $('#view-profile-username').text('@' + prof.username);
            $('#view-profile-bio').text(prof.bio || 'No bio added.');
            $('#view-profile-status').text(prof.status || 'Available');
            $('#view-profile-last-seen').text(prof.last_seen ? formatShortTime(prof.last_seen) : 'Recently');

            $('#btn-unfriend-confirm').off('click').on('click', async function () {
                if (confirm(`Remove ${prof.display_name || prof.username} from your friends?`)) {
                    await window.api.delete(`/api/v1/accounts/friends/${username}/`);
                    $('#modal-profile-view').removeClass('show');
                    loadFriends();
                    if (typeof window.loadConversations === 'function') window.loadConversations();
                }
            });
        } catch (e) {
            alert('Unable to load profile.');
        }
    }

    // -------------------------------------------------------------------------
    // 9. Push Notifications & Banner
    // -------------------------------------------------------------------------
    function initPushBanner() {
        if (!('Notification' in window)) return;
        if (Notification.permission === 'default' && safeGetStorage('push_banner_dismissed') !== '1') {
            $('#push-permission-banner').css('display', 'flex');
        }
        $('#btn-dismiss-push-banner').on('click', function () {
            safeSetStorage('push_banner_dismissed', '1');
            $('#push-permission-banner').slideUp(140);
        });
        $('#btn-enable-push-banner').on('click', function () {
            $('#push-notification-toggle').prop('checked', true).trigger('change');
            $('#push-permission-banner').slideUp(140);
        });
    }

    function initSettings() {
        $('#push-notification-toggle').on('change', async function () {
            const enabled = $(this).is(':checked');
            const statusLabel = $('#push-status-label');
            if (!('Notification' in window)) {
                statusLabel.text('Not supported in this browser');
                $(this).prop('checked', false);
                return;
            }
            if (enabled) {
                const permission = await Notification.requestPermission();
                if (permission === 'granted') {
                    statusLabel.text('On');
                    try {
                        const reg = await navigator.serviceWorker.ready;
                        const sub = await reg.pushManager.subscribe({
                            userVisibleOnly: true,
                            applicationServerKey: window.VAPID_PUBLIC_KEY || undefined
                        });
                        await window.api.post('/api/v1/platform/push/', { enabled: true, subscription: sub.toJSON() });
                    } catch (e) {
                        await window.api.post('/api/v1/platform/push/', { enabled: true });
                    }
                } else {
                    statusLabel.text('Blocked in browser');
                    $(this).prop('checked', false);
                }
            } else {
                statusLabel.text('Off');
                await window.api.post('/api/v1/platform/push/', { enabled: false });
            }
        });
    }

    // -------------------------------------------------------------------------
    // 10. Real Chat Integration
    // -------------------------------------------------------------------------
    function hookExistingChat() {
        window.loadConversations = function () {
            $.getJSON('/api/v1/conversation/', function (data) {
                const convList = $('#conversation-list');
                convList.empty();

                if (!data || data.length === 0) {
                    convList.html(`
                        <div class="empty-inline-state">
                            <div class="display-heading display-24">No chats yet</div>
                            <p>Add a friend to start messaging.</p>
                            <button type="button" class="btn-ui btn-ui-primary btn-ui-sm" id="btn-conv-empty-find">Find people</button>
                        </div>
                    `);
                    $('#btn-conv-empty-find').on('click', () => switchListTab('search'));
                    return;
                }

                data.forEach((conv) => {
                    const username = conv.username;
                    const isActive = username === window.currentRecipient ? ' active' : '';
                    const initials = username.substring(0, 2).toUpperCase();
                    const timeStr = formatShortTime(conv.last_timestamp);
                    const unreadCount = (App.unreadData.conversations && App.unreadData.conversations[username]) || 0;
                    const unreadClass = unreadCount > 0 ? ' is-unread' : '';
                    const unreadHtml = unreadCount > 0 ? `<span class="unread-pill">${unreadCount}</span>` : '';

                    let previewHtml = '<span>No messages yet</span>';
                    if (conv.last_message) {
                        if (conv.last_message.startsWith('[Encrypted')) {
                            previewHtml = '<svg class="icon icon-xs"><use href="#i-lock"></use></svg><span>Encrypted message</span>';
                        } else {
                            previewHtml = `<span>${escapeHtml(conv.last_message)}</span>`;
                        }
                    }

                    convList.append(`
                        <button type="button" class="list-row${isActive}${unreadClass}" data-username="${escapeHtml(username)}">
                            <span class="avatar">${escapeHtml(initials)}</span>
                            <span class="list-row-main">
                                <span class="list-row-top">
                                    <span class="list-row-name">${escapeHtml(username)}</span>
                                    <span class="list-row-time">${escapeHtml(timeStr)}</span>
                                </span>
                                <span class="list-row-bottom">
                                    <span class="list-row-preview">${previewHtml}</span>
                                    ${unreadHtml}
                                </span>
                            </span>
                        </button>
                    `);
                });

                if (window.FX && window.FX.applyListEnter) {
                    window.FX.applyListEnter(convList[0], '.list-row');
                }

                convList.find('.list-row').on('click', function () {
                    const targetUsername = $(this).data('username');
                    if (targetUsername) window.selectConversation(targetUsername);
                });
            }).fail(function () {
                $('#conversation-list').html('<div class="empty-inline-state"><p class="text-alert">Unable to load chats.</p></div>');
            });
        };

        window.loadRecentMessages = function (recipient) {
            if (typeof hideError === 'function') hideError();
            App.lastMessageMeta = null;
            App.lastDayKey = null;

            $.getJSON(`/api/v1/message/?target=${encodeURIComponent(recipient)}`, function (data) {
                const results = data.results || data;
                const msgList = $('#messages');
                msgList.empty();

                if (!results || results.length === 0) {
                    msgList.html(`
                        <li class="empty-inline-state" id="no-messages" style="margin-top: auto;">
                            <div class="display-heading display-24">No messages yet</div>
                            <p>Send a message below to start the conversation.</p>
                        </li>
                    `);
                    return;
                }

                for (let i = results.length - 1; i >= 0; i--) {
                    window.drawMessage(results[i]);
                }
                if (typeof window.scrollToBottom === 'function') window.scrollToBottom();
            }).fail(function (xhr) {
                const msgList = $('#messages');
                msgList.empty();
                const msg = xhr.status === 403
                    ? 'You can only message accepted friends.'
                    : 'Unable to load messages.';
                msgList.html(`<li class="empty-inline-state" style="margin-top: auto;"><p class="text-alert">${msg}</p></li>`);
            });
        };

        window.drawMessage = async function (message) {
            if ($(`#msg-${message.id}`).length > 0) return;

            const isSent = message.user === window.currentUser;
            const date = new Date(message.timestamp);
            const dayKey = isNaN(date.getTime()) ? '' : date.toDateString();

            if (dayKey && dayKey !== App.lastDayKey) {
                App.lastDayKey = dayKey;
                App.lastMessageMeta = null;
                $('#messages').append(`<li class="day-separator">${escapeHtml(formatDayLabel(date))}</li>`);
            }

            let isRunStart = true;
            if (App.lastMessageMeta && App.lastMessageMeta.user === message.user && !isNaN(date.getTime())) {
                const diffMs = Math.abs(date.getTime() - App.lastMessageMeta.ts);
                if (diffMs <= 5 * 60 * 1000) {
                    isRunStart = false;
                    // Remove meta from previous bubble in the same run
                    $(`#msg-${App.lastMessageMeta.id} .msg-meta`).remove();
                }
            }

            let displayText = message.body || '';
            let isUndecryptable = false;
            if (message.is_encrypted) {
                const peer = isSent ? message.recipient : message.user;
                try {
                    displayText = await window.E2EE.decrypt(peer, message.ciphertext, message.iv);
                } catch (e) {
                    isUndecryptable = true;
                    displayText = 'Can\u2019t decrypt, key missing';
                }
            }

            const timeFormatted = isNaN(date.getTime()) ? '' : date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
            const tickIcon = isSent ? '<svg class="icon icon-xs"><use href="#i-check-double"></use></svg>' : '';
            const lockIcon = message.is_encrypted ? '<svg class="icon icon-xs"><use href="#i-lock"></use></svg>' : '';

            const classes = [
                'msg-row',
                isSent ? 'sent' : 'received',
                isRunStart ? 'is-run-start' : '',
                isUndecryptable ? 'undecryptable' : ''
            ].filter(Boolean).join(' ');

            const restoreLink = isUndecryptable
                ? '<div style="margin-top: 6px;"><button type="button" class="btn-ui btn-ui-sm btn-inline-restore" style="height: 28px; font-size: 12px;">Restore key</button></div>'
                : '';

            const html = `
                <li class="${classes}" id="msg-${message.id}">
                    <div class="msg-bubble">
                        <div>${escapeHtml(displayText)}</div>
                        ${restoreLink}
                    </div>
                    <div class="msg-meta">
                        <span>${escapeHtml(timeFormatted)}</span>
                        ${tickIcon}
                        ${lockIcon}
                    </div>
                </li>
            `;

            const $el = $(html);
            $('#messages').append($el);
            $el.find('.btn-inline-restore').on('click', () => $('#modal-key-restore').addClass('show'));

            App.lastMessageMeta = { id: message.id, user: message.user, ts: isNaN(date.getTime()) ? 0 : date.getTime() };
            if (typeof window.scrollToBottom === 'function') window.scrollToBottom();
        };

        window.sendMessage = async function (recipient, body) {
            if (typeof hideError === 'function') hideError();
            if (!recipient) return;
            const text = body ? body.trim() : '';
            if (!text) return;

            let payload = { recipient: recipient, body: text };
            try {
                const encData = await window.E2EE.encrypt(recipient, text);
                payload = {
                    recipient: recipient,
                    body: '[Encrypted Message]',
                    ciphertext: encData.ciphertext,
                    iv: encData.iv,
                    key_version: encData.key_version,
                    is_encrypted: true
                };
            } catch (e) {
                payload = { recipient: recipient, body: text };
            }

            $.ajax({
                url: '/api/v1/message/',
                type: 'POST',
                data: JSON.stringify(payload),
                contentType: 'application/json',
                headers: { 'X-CSRFToken': typeof csrfToken !== 'undefined' ? csrfToken : '' },
                success: function (data) {
                    $('#no-messages').remove();
                    $('#no-chat-selected').remove();
                    window.drawMessage(data);
                    if (typeof scrollToBottom === 'function') scrollToBottom();
                    if (typeof updateConversationPreview === 'function') {
                        updateConversationPreview(recipient, payload.is_encrypted ? '[Encrypted Message]' : text);
                    }
                },
                error: function (xhr) {
                    const errMsg = (xhr.responseJSON && xhr.responseJSON.error) || 'Failed to send message.';
                    if (typeof showError === 'function') showError(errMsg);
                }
            });
        };

        const originalSelectConversation = window.selectConversation;
        window.selectConversation = async function (username) {
            if (typeof originalSelectConversation === 'function') {
                originalSelectConversation(username);
            }

            $('#app-shell-root').addClass('mobile-in-chat');
            $('#chat-empty-ambient').hide();
            $('#active-chat-header').css('display', 'flex');
            $('#chat-info-panel').show();

            if (safeGetStorage('e2ee_notice_dismissed') !== '1') {
                $('#e2ee-notice-bar').css('display', 'flex');
            }

            $('#chat-header').text(username);
            $('#header-recipient-avatar').text(username.substring(0, 2).toUpperCase());
            $('#header-recipient-status').text('Online');
            $('#header-presence-dot').addClass('online');
            $('#chat-input').attr('placeholder', `Message ${username}`);

            $('#info-panel-name').text(username);
            $('#info-panel-username').text(`@${username}`);
            $('#info-panel-avatar').text(username.substring(0, 2).toUpperCase());
            $('#info-panel-bio').text('No bio added.');

            try {
                const prof = await window.api.get(`/api/v1/accounts/profile/${encodeURIComponent(username)}/`);
                if (prof.display_name) $('#info-panel-name').text(prof.display_name);
                if (prof.bio) $('#info-panel-bio').text(prof.bio);
                if (prof.status) $('#header-recipient-status').text(prof.status);
            } catch (e) {}

            try {
                const fp = await window.E2EE.computeSafetyNumber(username);
                $('#info-panel-fingerprint').html(fp.map((b) => `<span>${b}</span>`).join(''));
            } catch (e) {
                $('#info-panel-fingerprint').text('No encryption key yet.');
            }

            updateEncryptionStateUI(username, window.E2EE.isVerified(username));

            try {
                await window.api.post('/api/v1/platform/unread/mark-read/', { username: username });
                fetchUnreadCounts();
            } catch (e) {}
        };
    }

    // -------------------------------------------------------------------------
    // Bootstrap
    // -------------------------------------------------------------------------
    $(document).ready(function () {
        $(document).on('click', '.tab-btn[data-tab]', function (e) {
            e.preventDefault();
            const tabName = $(this).data('tab');
            if (tabName) switchListTab(tabName);
        });

        $(document).on('click', '#btn-empty-find-people', function () {
            switchListTab('search');
        });

        $(document).on('click', '#btn-toggle-info-panel', function () {
            if (!window.currentRecipient) return;
            $('#chat-info-panel').toggleClass('is-open');
        });

        $(document).on('click', '#btn-close-info-panel', function () {
            $('#chat-info-panel').removeClass('is-open');
        });

        $(document).on('click', '#btn-details-more', function (e) {
            e.stopPropagation();
            const menu = $('#details-overflow-menu');
            const open = !menu.hasClass('is-open');
            menu.toggleClass('is-open', open);
            $(this).attr('aria-expanded', open ? 'true' : 'false');
        });

        $(document).on('click', '#info-btn-remove-friend', async function () {
            const username = window.currentRecipient;
            if (!username) return;
            $('#details-overflow-menu').removeClass('is-open');
            if (confirm(`Remove ${username} from your friends?`)) {
                await window.api.delete(`/api/v1/accounts/friends/${username}/`);
                window.location.reload();
            }
        });

        $(document).on('click', '.btn-close-modal', function () {
            $(this).closest('.modal-backdrop-ui').removeClass('show');
        });

        $(document).on('click', '.modal-backdrop-ui', function (e) {
            if ($(e.target).hasClass('modal-backdrop-ui')) {
                $(this).removeClass('show');
            }
        });

        $(window).on('focus', function () {
            if (window.currentRecipient) {
                window.api.post('/api/v1/platform/unread/mark-read/', { username: window.currentRecipient })
                    .then(fetchUnreadCounts)
                    .catch(() => {});
            }
        });

        initTheme();
        initRailNavigation();
        initSearch();
        initStoryControls();
        initSealAndE2EE();
        initProfileModals();
        initSettings();
        initPushBanner();
        hookExistingChat();

        if (typeof window.loadConversations === 'function') {
            window.loadConversations();
        }

        if (window.location.hash === '#people') {
            switchListTab('friends');
        } else if (window.location.hash === '#stories') {
            $('#modal-create-story').addClass('show');
        }

        (async function () {
            try {
                if (window.currentUser && window.E2EE) {
                    await window.E2EE.init(window.currentUser);
                }
            } catch (e) {
                console.warn('E2EE init warning:', e);
            }
            initPersonalWebSocket();
            loadStories();
            fetchUnreadCounts();
        })();
    });
})(window, jQuery);
