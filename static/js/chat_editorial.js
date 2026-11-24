/**
 * Postal Correspondence Frontend Application Logic
 * Strictly connects to real backend APIs and WebSockets.
 * NO FAKE DATA: empty states are displayed when no data exists in the database.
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
        currentRecipientData: null,
        charts: {},
        unreadData: { total_unread: 0, conversations: {} },
        personalSocket: null
    };

    // -------------------------------------------------------------------------
    // 1. Personal WebSocket Connection for Real-Time Signals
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
                        // Incoming message notification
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
                // Reconnect after 3s
                setTimeout(initPersonalWebSocket, 3000);
            };
        } catch (e) {
            console.warn('Personal WS init error:', e);
        }
    }

    // -------------------------------------------------------------------------
    // 2. Theme Management (Light "Paper" vs Dark "Night Press")
    // -------------------------------------------------------------------------
    function initTheme() {
        const savedTheme = localStorage.getItem('postal_theme');
        if (savedTheme) {
            document.documentElement.setAttribute('data-theme', savedTheme);
        } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
            document.documentElement.setAttribute('data-theme', 'dark');
        } else {
            document.documentElement.setAttribute('data-theme', 'light');
        }
        updateThemeIcon();

        $('#theme-toggle-btn').on('click', function () {
            const current = document.documentElement.getAttribute('data-theme') || 'light';
            const next = current === 'dark' ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', next);
            localStorage.setItem('postal_theme', next);
            updateThemeIcon();
            if ($('#broadsheet-view').is(':visible')) {
                loadBroadsheetData();
            }
        });
    }

    function updateThemeIcon() {
        const theme = document.documentElement.getAttribute('data-theme');
        const iconId = theme === 'dark' ? '#icon-sun' : '#icon-moon';
        $('#theme-icon use').attr('href', iconId);
    }

    // -------------------------------------------------------------------------
    // 3. Favicon & Document Title Unread Indicators
    // -------------------------------------------------------------------------
    function updateFaviconAndTitle(totalUnread) {
        App.unreadData.total_unread = totalUnread;
        const baseTitle = 'Letters & Dispatch';
        if (totalUnread > 0) {
            document.title = `(${totalUnread}) ${baseTitle}`;
        } else {
            document.title = baseTitle;
        }

        try {
            const canvas = document.createElement('canvas');
            canvas.width = 32;
            canvas.height = 32;
            const ctx = canvas.getContext('2d');

            ctx.fillStyle = '#F3EBDD';
            ctx.fillRect(0, 0, 32, 32);
            ctx.strokeStyle = '#1F1B16';
            ctx.lineWidth = 2;
            ctx.strokeRect(1, 1, 30, 30);

            ctx.strokeStyle = '#2F4A3A';
            ctx.lineWidth = 2;
            ctx.strokeRect(5, 8, 22, 16);
            ctx.beginPath();
            ctx.moveTo(5, 9);
            ctx.lineTo(16, 17);
            ctx.lineTo(27, 9);
            ctx.stroke();

            if (totalUnread > 0) {
                ctx.fillStyle = '#D9421C';
                ctx.beginPath();
                ctx.arc(24, 7, 6, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#F3EBDD';
                ctx.lineWidth = 1.5;
                ctx.stroke();
            }

            let link = document.querySelector("link[rel*='icon']");
            if (!link) {
                link = document.createElement('link');
                link.rel = 'icon';
                document.head.appendChild(link);
            }
            link.href = canvas.toDataURL('image/png');
        } catch (e) {
            console.warn('Favicon generation error:', e);
        }
    }

    async function fetchUnreadCounts() {
        try {
            const data = await window.api.get('/api/v1/platform/unread/');
            App.unreadData = data;
            updateFaviconAndTitle(data.total_unread);
            renderUnreadPostmarks();
        } catch (err) {
            // Silently handle if unauthenticated
        }
    }

    function renderUnreadPostmarks() {
        $('.conversation-item').each(function () {
            const username = $(this).data('username');
            const count = App.unreadData.conversations[username] || 0;
            $(this).find('.postmark-badge').remove();
            if (count > 0) {
                $(this).append(`<span class="postmark-badge" title="${count} unread">${count}</span>`);
            }
        });
    }

    // -------------------------------------------------------------------------
    // 4. Navigation Rail & Views Switcher
    // -------------------------------------------------------------------------
    function initRailNavigation() {
        $('.rail-btn[data-nav]').on('click', function () {
            const target = $(this).data('nav');
            $('.rail-btn').removeClass('active');
            $(this).addClass('active');

            if (target === 'broadsheet') {
                $('#chat-app-main-pane').hide();
                $('#broadsheet-view').show();
                loadBroadsheetData();
            } else {
                $('#broadsheet-view').hide();
                $('#chat-app-main-pane').show();

                if (target === 'conversations') {
                    switchListTab('conversations');
                } else if (target === 'contacts') {
                    switchListTab('friends');
                } else if (target === 'stories') {
                    $('#modal-create-story').addClass('show');
                } else if (target === 'settings') {
                    $('#modal-settings').addClass('show');
                }
            }
        });

        // Mobile bottom navigation
        $('.mobile-nav-btn').on('click', function () {
            const target = $(this).data('nav');
            $('.mobile-nav-btn').removeClass('active');
            $(this).addClass('active');

            if (target === 'broadsheet') {
                $('#chat-app-main-pane').hide();
                $('#broadsheet-view').show();
                loadBroadsheetData();
            } else {
                $('#broadsheet-view').hide();
                $('#chat-app-main-pane').show();
                $('.postal-app-layout').removeClass('mobile-in-chat');
                switchListTab(target);
            }
        });

        // Mobile Back Button
        $('#mobile-back-to-list').on('click', function () {
            $('.postal-app-layout').removeClass('mobile-in-chat');
        });
    }

    function switchListTab(tabName) {
        App.activeTab = tabName;
        $('.postal-tab-btn').removeClass('active');
        $(`.postal-tab-btn[data-tab="${tabName}"]`).addClass('active');

        $('.tab-pane-custom').removeClass('active').hide();
        const targetPane = $(`#tab-pane-${tabName}`);
        targetPane.addClass('active').show();

        if (tabName === 'conversations') {
            if (typeof window.loadConversations === 'function') window.loadConversations();
        } else if (tabName === 'friends') {
            loadFriends();
        } else if (tabName === 'requests') {
            loadRequests();
        } else if (tabName === 'search') {
            $('#search-people-input').focus();
        }
    }

    // -------------------------------------------------------------------------
    // 5. Contacts & Directory (Real DB)
    // -------------------------------------------------------------------------
    async function loadFriends() {
        const container = $('#friends-list-container');
        container.html(`
            <div class="skeleton-rule"></div>
            <div class="skeleton-rule short"></div>
            <div class="skeleton-rule medium"></div>
        `);

        try {
            const friends = await window.api.get('/api/v1/accounts/friends/');
            if (!friends || friends.length === 0) {
                container.html(`
                    <div class="editorial-empty-state">
                        <svg class="editorial-empty-glyph"><use href="#icon-contacts"></use></svg>
                        <div class="editorial-empty-text">No friends yet</div>
                        <p class="mono-meta">Search the directory to exchange letters.</p>
                    </div>
                `);
                return;
            }

            let html = '';
            friends.forEach(f => {
                const initials = (f.display_name || f.username).substring(0, 2).toUpperCase();
                html += `
                    <div class="conversation-item" data-username="${f.username}">
                        <div class="user-avatar" style="margin-right: 12px;">${initials}</div>
                        <div style="flex: 1; min-width: 0;">
                            <div style="display: flex; align-items: baseline; justify-content: space-between;">
                                <strong class="name-heading" style="font-size: 15px;">${f.display_name || f.username}</strong>
                            </div>
                            <div style="font-size: 12px; color: var(--ink-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                                ${f.custom_status || f.bio || 'Accepted Correspondent'}
                            </div>
                        </div>
                        <button class="postal-btn btn-view-profile" data-username="${f.username}" style="padding: 4px 8px; margin-left: 8px;" title="View Profile">
                            <svg class="postal-icon postal-icon-sm"><use href="#icon-user"></use></svg>
                        </button>
                    </div>
                `;
            });
            container.html(html);

            container.find('.conversation-item').on('click', function (e) {
                if ($(e.target).closest('.btn-view-profile').length) return;
                const username = $(this).data('username');
                window.selectConversation(username);
            });

            container.find('.btn-view-profile').on('click', function () {
                const username = $(this).data('username');
                showOtherUserProfile(username);
            });

        } catch (err) {
            container.html(`
                <div class="editorial-empty-state">
                    <p class="text-danger">Failed to load contacts.</p>
                    <button class="postal-btn" id="retry-friends-btn">Retry</button>
                </div>
            `);
            $('#retry-friends-btn').on('click', loadFriends);
        }
    }

    async function loadRequests() {
        const incContainer = $('#incoming-requests-list');
        const outContainer = $('#outgoing-requests-list');
        incContainer.html('<div class="skeleton-rule"></div><div class="skeleton-rule short"></div>');
        outContainer.html('<div class="skeleton-rule"></div>');

        try {
            const data = await window.api.get('/api/v1/accounts/requests/');
            const incoming = data.incoming || [];
            const outgoing = data.outgoing || [];

            if (incoming.length === 0) {
                incContainer.html('<p class="mono-meta" style="padding: 12px 16px;">No incoming requests.</p>');
            } else {
                let html = '';
                incoming.forEach(req => {
                    html += `
                        <div class="border-b-rule" style="padding: 12px 14px; background: var(--paper-2); margin-bottom: 8px;">
                            <div style="display: flex; justify-content: space-between; align-items: baseline;">
                                <strong class="name-heading" style="font-size: 15px;">${req.user.display_name}</strong>
                            </div>
                            <p style="font-size: 12.5px; font-style: italic; margin: 4px 0 10px;">"${req.note || 'Would like to exchange letters.'}"</p>
                            <div style="display: flex; gap: 8px;">
                                <button class="postal-btn postal-btn-primary btn-accept-req" data-id="${req.id}" style="padding: 4px 10px;">Accept</button>
                                <button class="postal-btn btn-decline-req" data-id="${req.id}" style="padding: 4px 10px;">Decline</button>
                            </div>
                        </div>
                    `;
                });
                incContainer.html(html);
            }

            if (outgoing.length === 0) {
                outContainer.html('<p class="mono-meta" style="padding: 12px 16px;">No pending outgoing requests.</p>');
            } else {
                let html = '';
                outgoing.forEach(req => {
                    html += `
                        <div class="border-b-rule" style="padding: 10px 14px; display: flex; align-items: center; justify-content: space-between;">
                            <div>
                                <strong style="font-size: 13px;">${req.recipient.display_name}</strong>
                                <div class="mono-meta" style="font-size: 10px;">Dispatched</div>
                            </div>
                            <button class="postal-btn btn-cancel-req" data-id="${req.id}" style="padding: 3px 8px; font-size: 11px;">Cancel</button>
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
            incContainer.html('<p class="text-danger" style="padding: 12px;">Failed to load requests.</p>');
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
        resultsBox.html('<div class="skeleton-rule"></div><div class="skeleton-rule short"></div>');

        try {
            const list = await window.api.get('/api/v1/accounts/search/', { q: query });
            if (!list || list.length === 0) {
                resultsBox.html(`
                    <div class="editorial-empty-state">
                        <svg class="editorial-empty-glyph"><use href="#icon-search"></use></svg>
                        <div class="editorial-empty-text">No correspondents found</div>
                        <p class="mono-meta">Search by username or display name.</p>
                    </div>
                `);
                return;
            }

            let html = '';
            list.forEach(u => {
                let actionBtn = '';
                if (u.relationship_status === 'friend') {
                    actionBtn = '<span class="mono-meta" style="color: var(--postal);">Friend</span>';
                } else if (u.relationship_status === 'incoming_request') {
                    actionBtn = '<span class="mono-meta" style="color: var(--postal);">Sent you a request</span>';
                } else if (u.relationship_status === 'pending_outgoing') {
                    actionBtn = '<span class="mono-meta">Request Pending</span>';
                } else {
                    actionBtn = `<button class="postal-btn postal-btn-primary btn-add-contact" data-username="${u.username}">Send Request</button>`;
                }

                html += `
                    <div class="conversation-item" style="cursor: default;">
                        <div class="user-avatar" style="margin-right: 12px;">${u.display_name.substring(0, 2).toUpperCase()}</div>
                        <div style="flex: 1; min-width: 0;">
                            <strong class="name-heading" style="font-size: 15px;">${u.display_name}</strong>
                            <div style="font-size: 12px; color: var(--ink-soft);">${u.bio || ''}</div>
                        </div>
                        <div style="margin-left: 10px;">
                            ${actionBtn}
                        </div>
                    </div>
                `;
            });
            resultsBox.html(html);

            resultsBox.find('.btn-add-contact').on('click', async function () {
                const username = $(this).data('username');
                $(this).prop('disabled', true).text('Dispatching...');
                await window.api.post('/api/v1/accounts/requests/', { username: username });
                $(this).replaceWith('<span class="mono-meta">Request Dispatched</span>');
            });

        } catch (err) {
            resultsBox.html('<p class="text-danger" style="padding: 14px;">Directory lookup failed.</p>');
        }
    }

    // -------------------------------------------------------------------------
    // 6. Stories: Contact Sheet Film Row & Fullscreen Viewer (Real DB)
    // -------------------------------------------------------------------------
    async function loadStories() {
        const strip = $('#stories-contact-strip');
        try {
            const storyGroups = await window.api.get('/api/v1/stories/');
            window.STORY_GROUPS = storyGroups || [];

            let html = `
                <div class="story-thumb-card is-self" id="card-your-story">
                    <div class="story-thumb-frame">
                        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%;">
                            <svg class="postal-icon" style="stroke: var(--postal);"><use href="#icon-plus"></use></svg>
                            <span class="mono-meta" style="font-size: 9px; margin-top: 4px;">Post</span>
                        </div>
                    </div>
                    <div class="story-user-label">Your Story</div>
                </div>
            `;

            (storyGroups || []).forEach((group, gIdx) => {
                if (group.is_self) {
                    // Update self story tile
                    return;
                }
                const unseenClass = group.has_unseen ? 'unseen' : 'seen';
                const latestItem = group.items[0];

                let previewContent = '';
                if (latestItem && latestItem.type === 'text') {
                    previewContent = `
                        <div class="story-thumb-inner" style="background-color: ${latestItem.bg_color}; color: #F3EBDD;">
                            ${latestItem.text.substring(0, 32)}...
                        </div>
                    `;
                } else if (latestItem && latestItem.type === 'image') {
                    previewContent = `
                        <div class="story-thumb-inner" style="background-color: var(--paper-2);">
                            <svg class="postal-icon"><use href="#icon-film"></use></svg>
                        </div>
                    `;
                }

                html += `
                    <div class="story-thumb-card ${unseenClass}" data-group-index="${gIdx}">
                        <div class="story-thumb-frame">
                            ${previewContent}
                        </div>
                        <div class="story-user-label">${group.user.display_name.split(' ')[0]}</div>
                    </div>
                `;
            });

            strip.html(html);

            $('#card-your-story').on('click', function () {
                const selfGroup = (window.STORY_GROUPS || []).find(g => g.is_self);
                if (selfGroup && selfGroup.items && selfGroup.items.length > 0) {
                    const idx = window.STORY_GROUPS.indexOf(selfGroup);
                    openStoryViewer(idx, 0);
                } else {
                    $('#modal-create-story').addClass('show');
                }
            });

            strip.find('.story-thumb-card:not(#card-your-story)').on('click', function () {
                const gIdx = $(this).data('group-index');
                openStoryViewer(gIdx, 0);
            });

        } catch (e) {
            console.error('Failed to load stories strip:', e);
        }
    }

    function openStoryViewer(groupIndex, itemIndex) {
        App.activeStoryGroup = groupIndex;
        App.activeStoryIndex = itemIndex;
        const group = window.STORY_GROUPS[groupIndex];
        if (!group) return;
        const item = group.items[itemIndex];
        if (!item) return;

        const viewer = $('#postal-story-viewer');
        viewer.addClass('active');

        // Progress ticks
        const progressStrip = $('#story-progress-strip');
        let progHtml = '';
        for (let i = 0; i < group.items.length; i++) {
            const completed = i < itemIndex ? 'completed' : '';
            progHtml += `
                <div class="story-tick-segment ${completed}" id="story-tick-${i}">
                    <div class="story-tick-fill" style="width: ${i < itemIndex ? '100%' : '0%'}"></div>
                </div>
            `;
        }
        progressStrip.html(progHtml);

        $('#story-author-name').text(group.user.display_name);
        $('#story-created-time').text(new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));

        if (group.is_self) {
            $('#story-owner-controls').show();
            $('#story-viewer-count-chip').text(`${item.viewers_count || 0} Viewers`);
            $('#story-delete-btn').show().data('story-id', item.id);
        } else {
            $('#story-owner-controls').hide();
            // Record view idempotently
            window.api.post(`/api/v1/stories/${item.id}/view/`).catch(() => {});
        }

        const body = $('#story-viewer-body');
        if (item.type === 'text') {
            body.html(`
                <div style="background-color: ${item.bg_color}; color: #F3EBDD; padding: 36px 28px; width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: center; border: 1.5px solid var(--ink);">
                    <div class="mono-meta" style="color: var(--rule); margin-bottom: 16px;">${item.caption || 'DISPATCH'}</div>
                    <blockquote style="font-family: 'Fraunces', serif; font-size: 22px; line-height: 1.4; border: none; padding: 0; margin: 0;">
                        ${item.text}
                    </blockquote>
                </div>
            `);
        } else if (item.type === 'image') {
            body.html(`
                <div style="width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; position: relative;">
                    <img src="${item.media_url}" alt="Story Media" style="max-width: 100%; max-height: 80%; border: 1.5px solid var(--ink); box-shadow: 3px 3px 0 var(--ink);" />
                    <p class="mono-meta" style="margin-top: 14px; text-align: center;">${item.caption || ''}</p>
                </div>
            `);
        }

        group.has_unseen = false;
        $(`.story-thumb-card[data-group-index="${groupIndex}"]`).removeClass('unseen').addClass('seen');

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

        $('#postal-story-viewer').on('mousedown touchstart', function (e) {
            if ($(e.target).closest('#story-close-btn, #story-delete-btn, #story-viewers-btn').length) return;
            App.storyPaused = true;
        }).on('mouseup touchend', function () {
            App.storyPaused = false;
        });

        $('#story-close-btn').on('click', closeStoryViewer);
        $(document).on('keydown', function (e) {
            if ($('#postal-story-viewer').hasClass('active')) {
                if (e.key === 'Escape') closeStoryViewer();
                if (e.key === 'ArrowRight') advanceStory(1);
                if (e.key === 'ArrowLeft') advanceStory(-1);
            }
        });

        $('#story-delete-btn').on('click', async function () {
            const storyId = $(this).data('story-id');
            if (confirm('Permanently delete this story dispatch?')) {
                await window.api.delete(`/api/v1/stories/${storyId}/`);
                closeStoryViewer();
                loadStories();
            }
        });

        $('#create-story-type-tabs .postal-tab-btn').on('click', function () {
            $('#create-story-type-tabs .postal-tab-btn').removeClass('active');
            $(this).addClass('active');
            const type = $(this).data('type');
            if (type === 'image') {
                $('#story-form-image-pane').show();
                $('#story-form-text-pane').hide();
            } else {
                $('#story-form-image-pane').hide();
                $('#story-form-text-pane').show();
            }
        });

        $('#story-file-input').on('change', function (e) {
            const file = e.target.files[0];
            if (!file) return;
            if (file.size > 5 * 1024 * 1024) {
                alert('File exceeds the postal limit of 5 Megabytes.');
                $(this).val('');
                return;
            }
            const reader = new FileReader();
            reader.onload = function (evt) {
                $('#story-image-preview').attr('src', evt.target.result).show();
            };
            reader.readAsDataURL(file);
        });

        $('#btn-submit-story').on('click', async function () {
            const isImage = $('#tab-story-image').hasClass('active');
            const formData = new FormData();

            if (isImage) {
                const fileInput = document.getElementById('story-file-input');
                if (!fileInput.files[0]) {
                    alert('Please select an image file first.');
                    return;
                }
                formData.append('type', 'image');
                formData.append('image', fileInput.files[0]);
                formData.append('caption', $('#story-image-caption').val() || '');
            } else {
                const text = $('#story-text-input').val().trim();
                if (!text) {
                    alert('Please write your dispatch text.');
                    return;
                }
                formData.append('type', 'text');
                formData.append('text', text);
                formData.append('bg_color', $('#story-bg-color').val() || '#2F4A3A');
                formData.append('caption', $('#story-text-caption').val() || '');
            }

            $(this).prop('disabled', true).text('Publishing...');
            try {
                await window.api.post('/api/v1/stories/', formData);
                $('#modal-create-story').removeClass('show');
                loadStories();
            } catch (err) {
                alert('Failed to publish story: ' + (err.message || err));
            } finally {
                $(this).prop('disabled', false).text('Publish Dispatch');
            }
        });
    }

    // -------------------------------------------------------------------------
    // 7. E2EE Wax Seal & Safety Number Fingerprint (Web Crypto)
    // -------------------------------------------------------------------------
    function initSealAndE2EE() {
        $('#header-seal-indicator').on('click', function () {
            openCustomsFingerprintModal();
        });

        $('#btn-dismiss-e2ee-banner').on('click', function () {
            $('#postal-e2ee-banner').slideUp(140);
        });

        $('#btn-copy-safety-number').on('click', function () {
            const text = $('#customs-safety-number-raw').text();
            navigator.clipboard.writeText(text).then(() => {
                $(this).text('COPIED!');
                setTimeout(() => $(this).text('COPY SAFETY NUMBER'), 1800);
            });
        });

        $('#btn-mark-verified').on('click', async function () {
            const username = window.currentRecipient;
            if (!username) return;

            const isCurrentlyVerified = window.E2EE.isVerified(username);
            const nextState = !isCurrentlyVerified;

            await window.E2EE.verifyFingerprint(username, nextState);
            updateSealDisplay(username, nextState);

            $(this).text(nextState ? 'UNVERIFY SAFETY NUMBER' : 'MARK AS VERIFIED');
            $('#customs-status-stamp').text(nextState ? 'VERIFIED' : 'UNVERIFIED')
                .toggleClass('verified', nextState);
        });

        $('#btn-e2ee-backup').on('click', function () {
            $('#modal-key-backup').addClass('show');
        });

        $('#btn-run-key-backup').on('click', async function () {
            const pass1 = $('#backup-passphrase').val();
            const pass2 = $('#backup-passphrase-confirm').val();
            if (pass1 !== pass2) {
                alert('Passphrases do not match.');
                return;
            }
            try {
                $(this).prop('disabled', true).text('Sealing...');
                await window.E2EE.backupKeys(pass1);
                alert('Cryptographic key bundle exported and downloaded.');
                $('#modal-key-backup').removeClass('show');
            } catch (err) {
                alert('Backup error: ' + err.message);
            } finally {
                $(this).prop('disabled', false).text('Export & Download');
            }
        });

        $('#btn-e2ee-restore').on('click', function () {
            $('#modal-key-restore').addClass('show');
        });

        $('#btn-run-key-restore').on('click', async function () {
            const fileInput = document.getElementById('restore-file-input');
            const pass = $('#restore-passphrase').val();
            if (!fileInput.files[0]) {
                alert('Please choose a backup file.');
                return;
            }
            const reader = new FileReader();
            reader.onload = async function (e) {
                try {
                    await window.E2EE.restoreKeys(e.target.result, pass);
                    alert('Cryptographic keyring successfully restored.');
                    $('#modal-key-restore').removeClass('show');
                } catch (err) {
                    alert('Restore failure: ' + err.message);
                }
            };
            reader.readAsText(fileInput.files[0]);
        });
    }

    async function openCustomsFingerprintModal() {
        const username = window.currentRecipient;
        if (!username) return;

        $('#modal-customs-fingerprint').addClass('show');
        $('#customs-partner-name').text(username);

        try {
            const blocks = await window.E2EE.computeSafetyNumber(username);
            const grid = $('#customs-blocks-grid');
            grid.html(blocks.map(b => `<div class="safety-block-cell">${b}</div>`).join(''));
            $('#customs-safety-number-raw').text(blocks.join(' '));

            const isVerified = window.E2EE.isVerified(username);
            $('#customs-status-stamp').text(isVerified ? 'VERIFIED' : 'UNVERIFIED')
                .toggleClass('verified', isVerified);
            $('#btn-mark-verified').text(isVerified ? 'UNVERIFY SAFETY NUMBER' : 'MARK AS VERIFIED');
        } catch (err) {
            $('#customs-blocks-grid').html('<p class="text-danger" style="grid-column: 1/-1;">Recipient has not published an encryption key yet.</p>');
        }
    }

    function updateSealDisplay(username, isVerified) {
        const seal = $('#header-seal-indicator');
        seal.removeClass('stamp-anim');
        void seal[0].offsetWidth;
        seal.addClass('stamp-anim');

        if (isVerified) {
            seal.addClass('verified').attr('title', `Verified with ${username}`);
            seal.html('<svg class="postal-icon" style="stroke: #F3EBDD;"><use href="#icon-seal-verified"></use></svg>');
        } else {
            seal.removeClass('verified').attr('title', `Unverified seal for ${username}`);
            seal.html('<svg class="postal-icon" style="stroke: var(--vermilion);"><use href="#icon-seal"></use></svg>');
        }
    }

    // -------------------------------------------------------------------------
    // 8. Profile Modals (Real DB)
    // -------------------------------------------------------------------------
    function initProfileModals() {
        $('#btn-open-my-profile').on('click', async function () {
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
            } catch (err) {
                console.error('Failed to load own profile:', err);
            }
        });

        // Avatar Crop via Canvas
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
                    const sx = (img.width - size) / 2;
                    const sy = (img.height - size) / 2;
                    ctx.drawImage(img, sx, sy, size, size, 0, 0, 160, 160);
                    const croppedUrl = canvas.toDataURL('image/jpeg', 0.9);
                    $('#profile-crop-preview').attr('src', croppedUrl).show();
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
            if (fileInput.files[0]) {
                formData.append('avatar', fileInput.files[0]);
            }

            $(this).prop('disabled', true).text('Saving...');
            try {
                await window.api.patch('/api/v1/accounts/profile/', formData);
                $('#modal-profile-edit').removeClass('show');
            } catch (e) {
                alert('Failed to save profile: ' + (e.message || e));
            } finally {
                $(this).prop('disabled', false).text('Save Profile');
            }
        });
    }

    async function showOtherUserProfile(username) {
        $('#modal-profile-view').addClass('show');
        try {
            const prof = await window.api.get(`/api/v1/accounts/profile/${encodeURIComponent(username)}/`);
            $('#view-profile-name').text(prof.display_name || prof.username);
            $('#view-profile-username').text('@' + prof.username);
            $('#view-profile-bio').text(prof.bio || 'Active letter correspondent.');
            $('#view-profile-status').text(prof.status || 'Available');
            $('#view-profile-last-seen').text(prof.last_seen ? new Date(prof.last_seen).toLocaleString() : 'Recently');
            $('#view-profile-fingerprint').text(window.E2EE.isVerified(username) ? 'VERIFIED CUSTOMS SEAL' : 'UNVERIFIED SEAL');

            $('#btn-unfriend-confirm').off('click').on('click', async function () {
                if (confirm(`Remove ${prof.display_name || prof.username} from your contacts?`)) {
                    await window.api.delete(`/api/v1/accounts/friends/${username}/`);
                    $('#modal-profile-view').removeClass('show');
                    loadFriends();
                    if (typeof window.loadConversations === 'function') window.loadConversations();
                }
            });
        } catch (e) {
            alert('Failed to load correspondent profile.');
        }
    }

    // -------------------------------------------------------------------------
    // 9. Push Settings
    // -------------------------------------------------------------------------
    function initSettings() {
        $('#push-notification-toggle').on('change', async function () {
            const enabled = $(this).is(':checked');
            const statusLabel = $('#push-status-label');

            if (!('Notification' in window)) {
                statusLabel.text('Unsupported in this browser').css('color', 'var(--vermilion)');
                $(this).prop('checked', false);
                return;
            }

            if (enabled) {
                const permission = await Notification.requestPermission();
                if (permission === 'granted') {
                    statusLabel.text('Granted & Active').css('color', 'var(--postal)');
                    try {
                        const reg = await navigator.serviceWorker.ready;
                        // Subscribe with push manager if available
                        const sub = await reg.pushManager.subscribe({
                            userVisibleOnly: true,
                            applicationServerKey: window.VAPID_PUBLIC_KEY || undefined
                        });
                        await window.api.post('/api/v1/platform/push/', {
                            enabled: true,
                            subscription: sub.toJSON()
                        });
                    } catch (e) {
                        // Fallback: register preference
                        await window.api.post('/api/v1/platform/push/', { enabled: true });
                    }
                } else {
                    statusLabel.text('Denied by user').css('color', 'var(--vermilion)');
                    $(this).prop('checked', false);
                }
            } else {
                statusLabel.text('Disabled').css('color', 'var(--ink-soft)');
                await window.api.post('/api/v1/platform/push/', { enabled: false });
            }
        });
    }

    // -------------------------------------------------------------------------
    // 10. Broadsheet Staff Analytics (Real DB)
    // -------------------------------------------------------------------------
    async function loadBroadsheetData(period = '30d') {
        try {
            const data = await window.api.get('/api/v1/platform/dashboard/', { period: period });
            $('#broadsheet-dateline').text(data.date_line);

            $('#kpi-total-users').text(data.kpis.total_registered_users.toLocaleString());
            $('#kpi-active-websockets').text(data.kpis.active_websockets_count);
            $('#kpi-acceptance-rate').text(data.kpis.friend_request_acceptance_rate + '%');
            $('#kpi-verification-rate').text(data.kpis.encryption_verification_rate + '%');

            if (App.charts.signups) App.charts.signups.destroy();
            App.charts.signups = new window.Chart(document.getElementById('chart-signups-canvas'), {
                type: 'line',
                data: {
                    labels: data.signups_timeline.labels,
                    datasets: [{
                        label: 'New Correspondents',
                        data: data.signups_timeline.counts,
                        borderColor: '#2F4A3A',
                        backgroundColor: 'rgba(47, 74, 58, 0.08)'
                    }]
                }
            });

            if (App.charts.stories) App.charts.stories.destroy();
            App.charts.stories = new window.Chart(document.getElementById('chart-stories-canvas'), {
                type: 'bar',
                data: {
                    labels: data.stories_timeline.labels,
                    datasets: [{
                        label: 'Dispatches Published',
                        data: data.stories_timeline.counts,
                        backgroundColor: '#2F4A3A'
                    }]
                }
            });

            if (App.charts.messages) App.charts.messages.destroy();
            App.charts.messages = new window.Chart(document.getElementById('chart-messages-canvas'), {
                type: 'doughnut',
                data: {
                    labels: data.messages_distribution.labels,
                    datasets: [{
                        data: data.messages_distribution.counts,
                        backgroundColor: ['#2F4A3A', '#D9421C', '#6F6552', '#1F1B16']
                    }]
                }
            });

            renderHeatmap(data.hourly_heatmap);

            let tableHtml = '';
            if (!data.top_active_users || data.top_active_users.length === 0) {
                tableHtml = '<tr><td colspan="5" class="mono-meta" style="text-align: center; padding: 18px;">No activity recorded in this range.</td></tr>';
            } else {
                data.top_active_users.forEach((u, i) => {
                    tableHtml += `
                        <tr>
                            <td class="mono-meta">#0${i + 1}</td>
                            <td><strong>${u.display_name || u.username}</strong></td>
                            <td class="mono-meta">${u.letters_sent}</td>
                            <td class="mono-meta">${u.stories_published}</td>
                            <td class="mono-meta">${u.last_active}</td>
                        </tr>
                    `;
                });
            }
            $('#broadsheet-top-users-body').html(tableHtml);

            $('#btn-export-broadsheet-csv').off('click').on('click', () => exportBroadsheetCSV(data));

        } catch (err) {
            console.warn('Broadsheet dashboard access restricted or unavailable:', err);
        }
    }

    function renderHeatmap(heatmapData) {
        const grid = $('#letterpress-heatmap-grid');
        grid.empty();

        grid.append('<div class="mono-meta" style="font-size: 9px;">DAY</div>');
        for (let h = 0; h < 24; h++) {
            grid.append(`<div class="mono-meta" style="font-size: 9px; text-align: center;">${h}</div>`);
        }

        heatmapData.forEach(row => {
            grid.append(`<div class="mono-meta" style="font-size: 10px; align-self: center;">${row.day}</div>`);
            row.hours.forEach((count, hour) => {
                let opacity = count > 0 ? Math.min(1, Math.max(0.12, count / 50)) : 0;
                let bg = count > 0 ? `rgba(47, 74, 58, ${opacity})` : 'transparent';
                grid.append(`
                    <div class="heatmap-cell" style="background-color: ${bg};" title="${row.day} ${hour}:00 — ${count} letters"></div>
                `);
            });
        });
    }

    function exportBroadsheetCSV(data) {
        let csv = 'Metric,Value\n';
        csv += `Total Registered Users,${data.kpis.total_registered_users}\n`;
        csv += `Active WebSockets,${data.kpis.active_websockets_count}\n`;
        csv += `Friend Request Acceptance Rate,${data.kpis.friend_request_acceptance_rate}%\n`;
        csv += `Daily Letters Dispatched,${data.kpis.daily_letters_dispatched}\n\n`;

        csv += 'Top Active Users,Letters Sent,Stories,Last Active\n';
        data.top_active_users.forEach(u => {
            csv += `"${u.display_name || u.username}",${u.letters_sent},${u.stories_published},"${u.last_active}"\n`;
        });

        const blob = new Blob([csv], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `broadsheet_analytics_${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    // -------------------------------------------------------------------------
    // 11. Real Chat Integration & Envelope Drawing (NO FAKE DATA)
    // -------------------------------------------------------------------------
    function hookExistingChat() {
        // Intercept loadConversations to render real database conversations
        window.loadConversations = function () {
            $.getJSON('/api/v1/conversation/', function (data) {
                const convList = $('#conversation-list');
                convList.empty();

                if (!data || data.length === 0) {
                    convList.html(`
                        <div class="editorial-empty-state">
                            <p class="mono-meta">No conversations yet.</p>
                        </div>
                    `);
                    return;
                }

                for (let i = 0; i < data.length; i++) {
                    const conv = data[i];
                    const username = conv.username;
                    const lastMsg = conv.last_message ? escapeHtml(conv.last_message) : 'No dispatches yet';
                    const isActive = (username === window.currentRecipient) ? ' active' : '';
                    const initials = username.substring(0, 2).toUpperCase();
                    const unreadCount = App.unreadData.conversations[username] || 0;
                    const unreadBadge = unreadCount > 0 ? `<span class="postmark-badge">${unreadCount}</span>` : '';

                    const itemHtml = `
                        <a href="javascript:void(0);" class="conversation-item${isActive}" data-username="${escapeHtml(username)}">
                            <div class="user-avatar" style="margin-right: 12px;">${initials}</div>
                            <div style="flex: 1; min-width: 0;">
                                <div style="display: flex; justify-content: space-between; align-items: baseline;">
                                    <strong class="name-heading" style="font-size: 15px;">${escapeHtml(username)}</strong>
                                </div>
                                <div class="last-message-preview" style="font-size: 12px; color: var(--ink-soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-top: 2px;">
                                    ${lastMsg}
                                </div>
                            </div>
                            ${unreadBadge}
                        </a>`;
                    convList.append(itemHtml);
                }

                $('.conversation-item').click(function () {
                    const targetUsername = $(this).data('username');
                    if (targetUsername) window.selectConversation(targetUsername);
                });
            }).fail(function () {
                $('#conversation-list').html('<div class="editorial-empty-state"><p class="mono-meta">No conversations found.</p></div>');
            });
        };

        // Intercept loadRecentMessages to fetch real database messages
        window.loadRecentMessages = function (recipient) {
            if (typeof hideError === 'function') hideError();
            $.getJSON(`/api/v1/message/?target=${encodeURIComponent(recipient)}`, function (data) {
                const results = data.results || data;
                const msgList = $('#messages');
                msgList.empty();

                if (!results || results.length === 0) {
                    msgList.html(`
                        <li class="editorial-empty-state" id="no-messages" style="margin: auto;">
                            <svg class="editorial-empty-glyph"><use href="#icon-envelope"></use></svg>
                            <div class="editorial-empty-text">No letters yet</div>
                            <p class="mono-meta">Send a letter to begin correspondence.</p>
                        </li>
                    `);
                    return;
                }

                // Render in chronological order
                for (let i = results.length - 1; i >= 0; i--) {
                    window.drawMessage(results[i]);
                }
                if (typeof window.scrollToBottom === 'function') window.scrollToBottom();
            }).fail(function (xhr) {
                const msgList = $('#messages');
                msgList.empty();
                if (xhr.status === 403) {
                    msgList.html(`
                        <li class="editorial-empty-state" style="margin: auto;">
                            <p class="text-danger">You can only exchange messages with accepted friends.</p>
                        </li>
                    `);
                } else {
                    msgList.html(`
                        <li class="editorial-empty-state" style="margin: auto;">
                            <p class="text-danger">Failed to load message history.</p>
                        </li>
                    `);
                }
            });
        };

        // Intercept drawMessage to handle decryption and envelope bubbles
        window.drawMessage = async function (message) {
            if ($(`#msg-${message.id}`).length > 0) return;

            const isSent = (message.user === window.currentUser);
            const positionClass = isSent ? 'sent' : 'received';
            let displayText = message.body || '';
            let isUndecryptable = false;

            if (message.is_encrypted) {
                const peer = isSent ? message.recipient : message.user;
                try {
                    displayText = await window.E2EE.decrypt(peer, message.ciphertext, message.iv);
                } catch (e) {
                    isUndecryptable = true;
                    displayText = 'Cannot decrypt (key missing)';
                }
            }

            const undecryptableClass = isUndecryptable ? 'undecryptable' : '';
            const date = new Date(message.timestamp);
            const timeFormatted = isNaN(date.getTime()) ? 'JUST NOW' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).toUpperCase();
            const senderInitial = (message.user || '?').substring(0, 2).toUpperCase();

            const messageHtml = `
                <li class="message-envelope ${positionClass} ${undecryptableClass}" id="msg-${message.id}">
                    <div class="envelope-body">
                        ${isUndecryptable ? '<div class="mono-meta" style="color: var(--vermilion); margin-bottom: 4px;"><svg class="postal-icon postal-icon-sm" style="stroke: var(--vermilion);"><use href="#icon-alert"></use></svg> CANNOT DECRYPT (KEY MISSING)</div>' : ''}
                        ${escapeHtml(displayText)}
                        <div class="envelope-meta">
                            <span>${senderInitial} &bull; ${isSent ? 'DISPATCHED' : 'RECEIVED'}</span>
                            <span class="mono-meta">${timeFormatted}</span>
                        </div>
                    </div>
                </li>
            `;

            $('#messages').append(messageHtml);
            if (typeof window.scrollToBottom === 'function') window.scrollToBottom();
        };

        // Intercept sendMessage to automatically encrypt if peer has key
        window.sendMessage = async function (recipient, body) {
            if (typeof hideError === 'function') hideError();
            if (!recipient) return;
            const text = body ? body.trim() : '';
            if (!text) return;

            let payload = {
                recipient: recipient,
                body: text
            };

            // Attempt E2EE encryption
            try {
                const encData = await window.E2EE.encrypt(recipient, text);
                payload = {
                    recipient: recipient,
                    body: '[Encrypted Dispatch]',
                    ciphertext: encData.ciphertext,
                    iv: encData.iv,
                    key_version: encData.key_version,
                    is_encrypted: true
                };
            } catch (e) {
                // If peer has no key, send plaintext
                payload = { recipient: recipient, body: text };
            }

            $.ajax({
                url: '/api/v1/message/',
                type: 'POST',
                data: JSON.stringify(payload),
                contentType: 'application/json',
                headers: {
                    'X-CSRFToken': (typeof csrfToken !== 'undefined') ? csrfToken : ''
                },
                success: function (data) {
                    $('#no-messages').remove();
                    $('#no-chat-selected').remove();
                    window.drawMessage(data);
                    if (typeof scrollToBottom === 'function') scrollToBottom();
                    if (typeof updateConversationPreview === 'function') updateConversationPreview(recipient, text);
                },
                error: function (xhr) {
                    let errMsg = 'Failed to dispatch letter.';
                    if (xhr.responseJSON && xhr.responseJSON.error) {
                        errMsg = xhr.responseJSON.error;
                    }
                    if (typeof showError === 'function') showError(errMsg);
                }
            });
        };

        // Selection hook
        const originalSelectConversation = window.selectConversation;
        window.selectConversation = async function (username) {
            if (typeof originalSelectConversation === 'function') {
                originalSelectConversation(username);
            }

            $('.postal-app-layout').addClass('mobile-in-chat');
            $('#header-recipient-name').text(username);
            $('#header-recipient-avatar').text(username.substring(0, 2).toUpperCase());

            const isVer = window.E2EE.isVerified(username);
            updateSealDisplay(username, !!isVer);

            // Atomically mark conversation read
            try {
                await window.api.post('/api/v1/platform/unread/mark-read/', { username: username });
                fetchUnreadCounts();
            } catch (e) {}
        };

        // Mark read when window is focused
        $(window).on('focus', function () {
            if (window.currentRecipient) {
                window.api.post('/api/v1/platform/unread/mark-read/', { username: window.currentRecipient }).then(fetchUnreadCounts).catch(() => {});
            }
        });

        $('.postal-modal-backdrop').on('click', function (e) {
            if ($(e.target).hasClass('postal-modal-backdrop') || $(e.target).closest('.btn-close-modal').length) {
                $(this).removeClass('show');
            }
        });
    }

    // -------------------------------------------------------------------------
    // Document Ready & Synchronous Global Event Delegation
    // -------------------------------------------------------------------------
    $(document).ready(function () {
        // Immediate synchronous DOM event delegation
        $(document).on('click', '.postal-tab-btn[data-tab]', function (e) {
            e.preventDefault();
            const tabName = $(this).data('tab');
            if (tabName) switchListTab(tabName);
        });

        $(document).on('click', '.rail-btn[data-nav]', function (e) {
            e.preventDefault();
            const target = $(this).data('nav');
            $('.rail-btn').removeClass('active');
            $(this).addClass('active');

            if (target === 'broadsheet') {
                $('#chat-app-main-pane').hide();
                $('#broadsheet-view').show();
                loadBroadsheetData();
            } else {
                $('#broadsheet-view').hide();
                $('#chat-app-main-pane').show();

                if (target === 'conversations') {
                    switchListTab('conversations');
                } else if (target === 'contacts') {
                    switchListTab('friends');
                } else if (target === 'stories') {
                    $('#modal-create-story').addClass('show');
                } else if (target === 'settings') {
                    $('#modal-settings').addClass('show');
                }
            }
        });

        $(document).on('click', '#theme-toggle-btn', function (e) {
            e.preventDefault();
            const current = document.documentElement.getAttribute('data-theme') || 'light';
            const next = current === 'dark' ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', next);
            localStorage.setItem('postal_theme', next);
            updateThemeIcon();
            if ($('#broadsheet-view').is(':visible')) {
                loadBroadsheetData();
            }
        });

        $(document).on('click', '#card-your-story, .story-thumb-card.is-self', function (e) {
            e.preventDefault();
            const selfGroup = (window.STORY_GROUPS || []).find(g => g.is_self);
            if (selfGroup && selfGroup.items && selfGroup.items.length > 0) {
                const idx = window.STORY_GROUPS.indexOf(selfGroup);
                openStoryViewer(idx, 0);
            } else {
                $('#modal-create-story').addClass('show');
            }
        });

        $(document).on('click', '.btn-close-modal', function (e) {
            e.preventDefault();
            $(this).closest('.postal-modal-backdrop').removeClass('show');
        });

        $(document).on('click', '.postal-modal-backdrop', function (e) {
            if ($(e.target).hasClass('postal-modal-backdrop')) {
                $(this).removeClass('show');
            }
        });

        $(document).on('click', '#header-seal-indicator', function (e) {
            e.preventDefault();
            openCustomsClearanceModal();
        });

        $(document).on('click', '#btn-dismiss-e2ee-banner', function (e) {
            e.preventDefault();
            $('#postal-e2ee-banner').slideUp(160);
        });

        $(document).on('click', '#btn-open-my-profile', function (e) {
            e.preventDefault();
            openMyProfile();
        });

        // Initialize component handlers
        try { initTheme(); } catch (e) { console.error('initTheme error:', e); }
        try { initRailNavigation(); } catch (e) { console.error('initRailNavigation error:', e); }
        try { initSearch(); } catch (e) { console.error('initSearch error:', e); }
        try { initStoryControls(); } catch (e) { console.error('initStoryControls error:', e); }
        try { initSealAndE2EE(); } catch (e) { console.error('initSealAndE2EE error:', e); }
        try { initProfileModals(); } catch (e) { console.error('initProfileModals error:', e); }
        try { initSettings(); } catch (e) { console.error('initSettings error:', e); }
        try { hookExistingChat(); } catch (e) { console.error('hookExistingChat error:', e); }

        // Start background tasks without blocking synchronous clicks
        (async function () {
            try {
                if (window.currentUser && window.E2EE) {
                    await window.E2EE.init(window.currentUser);
                }
            } catch (e) {
                console.warn('E2EE key initialization warning:', e);
            }

            try { initPersonalWebSocket(); } catch (e) { console.error('initPersonalWebSocket error:', e); }
            try { await loadStories(); } catch (e) { console.error('loadStories error:', e); }
            try { await fetchUnreadCounts(); } catch (e) { console.error('fetchUnreadCounts error:', e); }
        })();
    });

})(window, jQuery);
