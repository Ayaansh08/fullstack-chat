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
    $('#chat-alert-text').text(msg);
    chatAlert.css('display', 'flex');
}

function hideError() {
    $('#chat-alert-text').text('');
    chatAlert.hide();
}

function syncSendButtonState() {
    const hasChat = Boolean(window.currentRecipient || currentRecipient);
    const hasText = Boolean(chatInput.val() && chatInput.val().trim().length > 0);
    chatButton.prop('disabled', !(hasChat && hasText));
}

function autoResizeComposer() {
    const el = chatInput[0];
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 120) + 'px';
}

function enableInput() {
    chatInput.prop('disabled', false);
    syncSendButtonState();
    chatInput.focus();
}

function disableInput() {
    chatInput.prop('disabled', true);
    chatButton.prop('disabled', true);
}

function scrollToBottom() {
    if (messageList[0]) {
        messageList.scrollTop(messageList[0].scrollHeight);
    }
}

function updateConversationPreview(username, lastMessage) {
    const item = $(`#conversation-list .list-row[data-username="${username}"]`);
    if (item.length > 0) {
        const preview = item.find('.list-row-preview');
        if (preview.length > 0) {
            if (typeof lastMessage === 'string' && lastMessage.startsWith('[Encrypted')) {
                preview.html('<svg class="icon icon-xs"><use href="#i-lock"></use></svg><span>Encrypted message</span>');
            } else {
                preview.text(lastMessage || 'No messages yet');
            }
        }
    }
}

function loadConversations() {
    if (typeof window.loadConversations === 'function' && window.loadConversations !== loadConversations) {
        window.loadConversations();
    }
}

function drawMessage(message) {
    if (typeof window.drawMessage === 'function' && window.drawMessage !== drawMessage) {
        window.drawMessage(message);
    }
}

function loadRecentMessages(recipient) {
    if (typeof window.loadRecentMessages === 'function' && window.loadRecentMessages !== loadRecentMessages) {
        window.loadRecentMessages(recipient);
    }
}

function fetchAndAppendMessage(messageId) {
    $.getJSON(`/api/v1/message/${messageId}/`, function (data) {
        if ((data.user === currentRecipient && data.recipient === currentUser) ||
            (data.user === currentUser && data.recipient === currentRecipient)) {
            $('#no-messages').remove();
            $('#no-chat-selected').remove();
            window.drawMessage(data);
            scrollToBottom();
        }
        const partner = (data.user === currentUser) ? data.recipient : data.user;
        updateConversationPreview(partner, data.body);
    }).fail(function (err) {
        console.error('Failed to retrieve message ID ' + messageId, err);
    });
}

function connectWebSocket(target) {
    if (currentSocket) {
        try {
            currentSocket.onclose = null;
            currentSocket.onerror = null;
            currentSocket.close();
        } catch (e) {}
        currentSocket = null;
    }

    const wsScheme = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
    const wsUrl = `${wsScheme}${window.location.host}/ws/${encodeURIComponent(target)}/`;
    currentSocket = new WebSocket(wsUrl);

    currentSocket.onopen = function () {
        hideError();
    };

    currentSocket.onmessage = function (e) {
        try {
            const data = JSON.parse(e.data);
            if (data.message) {
                fetchAndAppendMessage(data.message);
            }
        } catch (err) {
            console.error('Error parsing WebSocket message:', err);
        }
    };

    currentSocket.onerror = function () {
        showError('Connection lost. Live updates may be delayed.');
    };
}

function selectConversation(username) {
    if (!username || typeof username !== 'string') return;
    currentRecipient = username;
    window.currentRecipient = username;

    conversationList.find('.list-row').removeClass('active');
    conversationList.find(`.list-row[data-username="${username}"]`).addClass('active');

    enableInput();
    window.loadRecentMessages(username);
    connectWebSocket(username);
}

function sendMessage(recipient, body) {
    if (typeof window.sendMessage === 'function' && window.sendMessage !== sendMessage) {
        window.sendMessage(recipient, body);
    }
}

$(document).ready(function () {
    disableInput();

    chatInput.on('input', function () {
        autoResizeComposer();
        syncSendButtonState();
    });

    chatInput.on('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            if (!chatButton.prop('disabled')) {
                chatButton.click();
            }
        }
    });

    chatButton.on('click', function () {
        const text = chatInput.val();
        if (!text || !text.trim()) return;
        window.sendMessage(currentRecipient, text);
        chatInput.val('');
        autoResizeComposer();
        syncSendButtonState();
    });
});
