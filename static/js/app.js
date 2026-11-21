let currentRecipient = '';
let currentSocket = null;
let chatInput = $('#chat-input');
let chatButton = $('#btn-send');
let conversationList = $('#conversation-list');
let messageList = $('#messages');
let chatHeader = $('#chat-header');
let chatAlert = $('#chat-alert');

function escapeHtml(text) {
    if (!text) return '';
    return $('<div>').text(text).html();
}

function showError(msg) {
    chatAlert.text(msg).show();
}

function hideError() {
    chatAlert.text('').hide();
}

function enableInput() {
    chatInput.prop('disabled', false);
    chatButton.prop('disabled', false);
    chatInput.focus();
}

function disableInput() {
    chatInput.prop('disabled', true);
    chatButton.prop('disabled', true);
}

function scrollToBottom() {
    messageList.scrollTop(messageList.prop('scrollHeight'));
}

function updateConversationPreview(username, lastMessage) {
    const item = $(`#conversation-list .conversation-item[data-username="${username}"]`);
    if (item.length > 0) {
        let preview = item.find('.last-message-preview');
        if (preview.length === 0) {
            item.append(`<br><small class="text-muted last-message-preview" style="display:block; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"></small>`);
            preview = item.find('.last-message-preview');
        }
        preview.text(lastMessage);
    }
}

function loadConversations() {
    if (typeof window.loadConversations === 'function' && window.loadConversations !== loadConversations) {
        window.loadConversations();
        return;
    }
    $.getJSON('/api/v1/conversation/', function (data) {
        conversationList.empty();
        if (!data || data.length === 0) {
            conversationList.html(`
                <div class="editorial-empty-state">
                    <p class="mono-meta">No conversations yet.</p>
                </div>
            `);
            return;
        }

        for (let i = 0; i < data.length; i++) {
            const conv = data[i];
            const username = conv.username;
            const lastMsg = conv.last_message ? escapeHtml(conv.last_message) : '';
            const isActive = (username === currentRecipient) ? ' active' : '';

            const itemHtml = `
                <a href="javascript:void(0);" class="list-group-item conversation-item${isActive}" data-username="${escapeHtml(username)}">
                    <strong><i class="fa fa-user"></i> ${escapeHtml(username)}</strong>
                    ${lastMsg ? `<br><small class="text-muted last-message-preview" style="display:block; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${lastMsg}</small>` : ''}
                </a>`;
            $(itemHtml).appendTo(conversationList);
        }

        $('.conversation-item').click(function () {
            const targetUsername = $(this).data('username');
            if (targetUsername) {
                selectConversation(targetUsername);
            }
        });
    }).fail(function (xhr, status, error) {
        console.error('Failed to load conversations:', error);
        conversationList.html('<div class="list-group-item text-danger">Failed to load conversations.</div>');
    });
}

function drawMessage(message) {
    if ($(`#msg-${message.id}`).length > 0) {
        return; // Already drawn
    }

    let position = 'left';
    if (message.user === currentUser) {
        position = 'right';
    }

    const date = new Date(message.timestamp);
    const timeFormatted = isNaN(date.getTime()) ? '' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const messageItem = `
        <li class="message ${position}" id="msg-${message.id}">
            <div class="avatar">${escapeHtml(message.user)}</div>
            <div class="text_wrapper">
                <div class="text">
                    ${escapeHtml(message.body)}<br>
                    <span class="small text-muted">${timeFormatted}</span>
                </div>
            </div>
        </li>`;

    $(messageItem).appendTo(messageList);
}

function loadRecentMessages(recipient) {
    hideError();
    // Default limit of 15 messages (newest first from server)
    $.getJSON(`/api/v1/message/?target=${encodeURIComponent(recipient)}`, function (data) {
        messageList.empty();
        const results = data.results || data;

        if (!results || results.length === 0) {
            messageList.html(`
                <li class="text-center text-muted" id="no-messages" style="padding: 40px 20px; list-style: none;">
                    <i class="fa fa-comment-o fa-2x" style="margin-bottom: 10px; display: block;"></i>
                    No messages yet. Send a message to start the conversation!
                </li>`);
            return;
        }

        // Server returns latest messages ordered newest-first (-timestamp).
        // Loop backwards to draw in chronological order (oldest at top, newest at bottom).
        for (let i = results.length - 1; i >= 0; i--) {
            drawMessage(results[i]);
        }
        scrollToBottom();
    }).fail(function (xhr) {
        let errMsg = 'Failed to load messages.';
        if (xhr.status === 404) {
            errMsg = 'Selected conversation was not found.';
        }
        showError(errMsg);
    });
}

function fetchAndAppendMessage(messageId) {
    $.getJSON(`/api/v1/message/${messageId}/`, function (data) {
        // Ensure the message belongs to the current open conversation
        if ((data.user === currentRecipient && data.recipient === currentUser) ||
            (data.user === currentUser && data.recipient === currentRecipient)) {
            $('#no-messages').remove();
            $('#no-chat-selected').remove();
            drawMessage(data);
            scrollToBottom();
        }
        // Update snippet in conversation list
        const partner = (data.user === currentUser) ? data.recipient : data.user;
        updateConversationPreview(partner, data.body);
    }).fail(function (err) {
        console.error('Failed to retrieve message ID ' + messageId, err);
    });
}

function connectWebSocket(target) {
    // Close existing WebSocket connection if open
    if (currentSocket) {
        try {
            currentSocket.onclose = null;
            currentSocket.onerror = null;
            currentSocket.close();
        } catch (e) {
            console.warn('Error closing existing socket:', e);
        }
        currentSocket = null;
    }

    const wsScheme = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
    const wsUrl = `${wsScheme}${window.location.host}/ws/${encodeURIComponent(target)}/`;

    currentSocket = new WebSocket(wsUrl);

    currentSocket.onopen = function () {
        console.log('WebSocket connected for conversation with ' + target);
        hideError();
    };

    currentSocket.onmessage = function (e) {
        try {
            const data = JSON.parse(e.data);
            const msgId = data.message;
            if (msgId) {
                fetchAndAppendMessage(msgId);
            }
        } catch (err) {
            console.error('Error parsing WebSocket message:', err);
        }
    };

    currentSocket.onerror = function (e) {
        console.error('WebSocket connection error:', e);
        showError('WebSocket connection failure. Real-time updates may be unavailable.');
    };

    currentSocket.onclose = function (e) {
        console.log('WebSocket closed for ' + target, e);
    };
}

function selectConversation(username) {
    if (!username || typeof username !== 'string') {
        showError('Invalid conversation selection.');
        return;
    }

    currentRecipient = username;

    // Update active highlight in conversation list
    conversationList.find('.conversation-item').removeClass('active');
    conversationList.find(`.conversation-item[data-username="${username}"]`).addClass('active');

    // Update conversation indication in message area
    chatHeader.html(`<i class="fa fa-user"></i> Conversation with <strong>${escapeHtml(username)}</strong>`);

    // Enable input and send button
    enableInput();

    // 1. Retrieve latest 10-15 messages for selected conversation
    loadRecentMessages(username);

    // 2. Establish WebSocket connection for this conversation
    connectWebSocket(username);
}

function sendMessage(recipient, body) {
    hideError();

    if (!recipient) {
        showError('Please select a conversation first.');
        return;
    }

    const trimmedBody = body ? body.trim() : '';
    if (!trimmedBody) {
        showError('Message cannot be empty.');
        return;
    }

    $.ajax({
        url: '/api/v1/message/',
        type: 'POST',
        data: JSON.stringify({
            recipient: recipient,
            body: trimmedBody
        }),
        contentType: 'application/json',
        headers: {
            'X-CSRFToken': (typeof csrfToken !== 'undefined') ? csrfToken : ''
        },
        success: function (data) {
            $('#no-messages').remove();
            $('#no-chat-selected').remove();
            drawMessage(data);
            scrollToBottom();
            updateConversationPreview(recipient, data.body);
        },
        error: function (xhr) {
            let errMsg = 'Failed to send message.';
            if (xhr.responseJSON) {
                if (xhr.responseJSON.body) {
                    errMsg = Array.isArray(xhr.responseJSON.body) ? xhr.responseJSON.body[0] : xhr.responseJSON.body;
                } else if (xhr.responseJSON.recipient) {
                    errMsg = Array.isArray(xhr.responseJSON.recipient) ? xhr.responseJSON.recipient[0] : xhr.responseJSON.recipient;
                } else if (xhr.responseJSON.error) {
                    errMsg = xhr.responseJSON.error;
                }
            }
            showError(errMsg);
        }
    });
}

$(document).ready(function () {
    disableInput();
    loadConversations();

    chatInput.keypress(function (e) {
        if (e.which === 13 && !e.shiftKey) {
            e.preventDefault();
            chatButton.click();
        }
    });

    chatButton.click(function () {
        const text = chatInput.val();
        if (!text || !text.trim()) {
            showError('Message cannot be empty.');
            return;
        }
        sendMessage(currentRecipient, text);
        chatInput.val('');
    });
});



