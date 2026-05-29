(function () {
    if (window.__gearzoneChatLoaded) return;
    window.__gearzoneChatLoaded = true;

    const style = document.createElement('style');
    style.textContent = `
        .gz-chat-launcher {
            position: fixed;
            right: 24px;
            bottom: 24px;
            width: 62px;
            height: 62px;
            border: none;
            border-radius: 999px;
            background: linear-gradient(135deg, #111827 0%, #f97316 100%);
            color: #fff;
            box-shadow: 0 20px 40px rgba(17, 24, 39, 0.18);
            z-index: 9999;
            cursor: pointer;
            font-size: 22px;
        }
        .gz-chat-panel {
            position: fixed;
            right: 24px;
            bottom: 98px;
            width: min(380px, calc(100vw - 24px));
            height: min(620px, calc(100vh - 130px));
            background: rgba(255, 255, 255, 0.98);
            border: 1px solid rgba(228, 228, 231, 0.9);
            border-radius: 28px;
            box-shadow: 0 30px 70px rgba(15, 23, 42, 0.18);
            overflow: hidden;
            z-index: 9999;
            display: none;
            flex-direction: column;
            backdrop-filter: blur(14px);
        }
        .gz-chat-panel.open { display: flex; }
        .gz-chat-header {
            padding: 18px 20px 14px;
            color: #fff;
            background: linear-gradient(135deg, #18181b 0%, #f97316 100%);
        }
        .gz-chat-header-top {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
        }
        .gz-chat-header-title {
            font-size: 15px;
            font-weight: 900;
            letter-spacing: 0.16em;
            text-transform: uppercase;
            margin: 0 0 6px;
        }
        .gz-chat-header-desc {
            margin: 0;
            font-size: 13px;
            line-height: 1.5;
            color: rgba(255, 255, 255, 0.86);
        }
        .gz-chat-close {
            border: none;
            width: 38px;
            height: 38px;
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.12);
            color: #fff;
            cursor: pointer;
            font-size: 16px;
        }
        .gz-chat-suggestions {
            display: flex;
            gap: 8px;
            padding: 12px 16px 0;
            overflow-x: auto;
            scrollbar-width: none;
        }
        .gz-chat-suggestions::-webkit-scrollbar { display: none; }
        .gz-chat-chip {
            white-space: nowrap;
            border: 1px solid #fed7aa;
            background: #fff7ed;
            color: #9a3412;
            border-radius: 999px;
            padding: 8px 12px;
            font-size: 12px;
            font-weight: 700;
            cursor: pointer;
        }
        .gz-chat-messages {
            flex: 1;
            overflow-y: auto;
            padding: 16px;
            background:
                radial-gradient(circle at top left, rgba(249, 115, 22, 0.06), transparent 32%),
                linear-gradient(180deg, #fff 0%, #fafafa 100%);
        }
        .gz-chat-row {
            display: flex;
            margin-bottom: 12px;
        }
        .gz-chat-row.user { justify-content: flex-end; }
        .gz-chat-row.bot { justify-content: flex-start; }
        .gz-chat-bubble {
            max-width: 82%;
            padding: 12px 14px;
            border-radius: 18px;
            font-size: 14px;
            line-height: 1.6;
            white-space: pre-wrap;
            word-break: break-word;
            box-shadow: 0 8px 20px rgba(15, 23, 42, 0.05);
        }
        .gz-chat-row.user .gz-chat-bubble {
            background: #111827;
            color: #fff;
            border-bottom-right-radius: 8px;
        }
        .gz-chat-row.bot .gz-chat-bubble {
            background: #fff;
            color: #18181b;
            border: 1px solid #e4e4e7;
            border-bottom-left-radius: 8px;
        }
        .gz-chat-form {
            padding: 14px;
            border-top: 1px solid #f4f4f5;
            background: #fff;
        }
        .gz-chat-input-wrap {
            display: flex;
            align-items: center;
            gap: 10px;
            border: 1px solid #e4e4e7;
            border-radius: 18px;
            padding: 8px 8px 8px 14px;
        }
        .gz-chat-input {
            flex: 1;
            border: none;
            outline: none;
            font-size: 14px;
            background: transparent;
        }
        .gz-chat-send {
            border: none;
            width: 44px;
            height: 44px;
            border-radius: 14px;
            background: #111827;
            color: #fff;
            cursor: pointer;
            font-size: 16px;
            flex-shrink: 0;
        }
        .gz-chat-send:disabled,
        .gz-chat-input:disabled {
            opacity: 0.65;
            cursor: not-allowed;
        }
        .gz-chat-note {
            margin-top: 8px;
            font-size: 11px;
            color: #71717a;
            line-height: 1.5;
        }
        .gz-chat-typing {
            display: inline-flex;
            gap: 5px;
            align-items: center;
        }
        .gz-chat-typing span {
            width: 7px;
            height: 7px;
            border-radius: 999px;
            background: #fb923c;
            animation: gz-chat-bounce 1s infinite ease-in-out;
        }
        .gz-chat-typing span:nth-child(2) { animation-delay: 0.12s; }
        .gz-chat-typing span:nth-child(3) { animation-delay: 0.24s; }
        @keyframes gz-chat-bounce {
            0%, 80%, 100% { transform: translateY(0); opacity: 0.45; }
            40% { transform: translateY(-4px); opacity: 1; }
        }
        @media (max-width: 640px) {
            .gz-chat-panel {
                right: 12px;
                left: 12px;
                width: auto;
                bottom: 88px;
                height: calc(100vh - 112px);
                border-radius: 22px;
            }
            .gz-chat-launcher {
                right: 16px;
                bottom: 16px;
            }
        }
    `;
    document.head.appendChild(style);

    const sessionStorageKey = 'gearzone_chat_session';
    const sessionKey = localStorage.getItem(sessionStorageKey) || `guest_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(sessionStorageKey, sessionKey);

    const root = document.createElement('div');
    root.innerHTML = `
        <button class="gz-chat-launcher" type="button" title="Mở trợ lý GEARZONE">
            <i class="fa-solid fa-comments"></i>
        </button>
        <section class="gz-chat-panel" aria-label="GEARZONE Chat Assistant">
            <div class="gz-chat-header">
                <div class="gz-chat-header-top">
                    <div>
                        <p class="gz-chat-header-title">GEARZONE ASSIST</p>
                        <p class="gz-chat-header-desc">Hỗ trợ sản phẩm, đơn hàng, OTP, thanh toán QR và kết nối admin khi cần.</p>
                    </div>
                    <button class="gz-chat-close" type="button" title="Đóng chat">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
            </div>
            <div class="gz-chat-suggestions">
                <button class="gz-chat-chip" type="button" data-question="Kiểm tra đơn hàng gần nhất của mình">Đơn hàng</button>
                <button class="gz-chat-chip" type="button" data-question="Hướng dẫn thanh toán bằng mã QR">Thanh toán QR</button>
                <button class="gz-chat-chip" type="button" data-question="Gợi ý cho mình vài mẫu chuột gaming dưới 500k">Chuột dưới 500k</button>
                <button class="gz-chat-chip" type="button" data-question="Bảo hành và đổi trả như thế nào">Bảo hành</button>
            </div>
            <div class="gz-chat-messages" id="gz-chat-messages"></div>
            <form class="gz-chat-form" id="gz-chat-form">
                <div class="gz-chat-input-wrap">
                    <input id="gz-chat-input" class="gz-chat-input" type="text" placeholder="Nhập câu hỏi của bạn..." maxlength="1000">
                    <button class="gz-chat-send" type="submit" title="Gửi tin nhắn">
                        <i class="fa-solid fa-paper-plane"></i>
                    </button>
                </div>
                <p class="gz-chat-note">Mẹo: hỏi về đơn hàng, chuột/bàn phím/tai nghe, OTP, QR, vận chuyển hoặc yêu cầu admin hỗ trợ trực tiếp.</p>
            </form>
        </section>
    `;
    document.body.appendChild(root);

    const launcher = root.querySelector('.gz-chat-launcher');
    const panel = root.querySelector('.gz-chat-panel');
    const closeBtn = root.querySelector('.gz-chat-close');
    const messageBox = root.querySelector('#gz-chat-messages');
    const form = root.querySelector('#gz-chat-form');
    const input = root.querySelector('#gz-chat-input');
    const sendButton = root.querySelector('.gz-chat-send');
    const pendingRequestIds = new Set();
    let chatStream = null;
    let chatStreamConnected = false;
    let typingRow = null;
    let isSending = false;

    function getCurrentUser() {
        try {
            return JSON.parse(localStorage.getItem('user')) || null;
        } catch (error) {
            return null;
        }
    }

    function normalizeIncomingText(text) {
        const value = String(text || '');
        if (!/[ÃÂÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßâ€žâ€¦]/.test(value)) {
            return value;
        }

        try {
            const bytes = Uint8Array.from(Array.from(value, char => char.charCodeAt(0) & 0xff));
            const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
            const suspiciousScore = (value.match(/[ÃÂÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßâ€žâ€¦]/g) || []).length;
            const decodedScore = (decoded.match(/[ÃÂÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞßâ€žâ€¦]/g) || []).length;
            return decodedScore < suspiciousScore ? decoded : value;
        } catch (error) {
            return value;
        }
    }

    function escapeHtml(text) {
        return normalizeIncomingText(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatMessageContent(text) {
        const escaped = escapeHtml(text);
        const linked = escaped.replace(/((?:https?:\/\/|\/)[^\s<]+)/g, (match) => {
            const href = match.startsWith('/') ? match : match;
            return `<a href="${href}" target="_blank" rel="noopener noreferrer" style="color:#f97316;font-weight:700;text-decoration:underline;">Mo lien ket</a>`;
        });
        return linked.replace(/\n/g, '<br>');
    }

    function appendMessage(senderType, text) {
        const row = document.createElement('div');
        row.className = `gz-chat-row ${senderType === 'user' ? 'user' : 'bot'}`;
        row.innerHTML = `<div class="gz-chat-bubble">${formatMessageContent(text)}</div>`;
        messageBox.appendChild(row);
        messageBox.scrollTop = messageBox.scrollHeight;
    }

    function setTyping(visible) {
        if (visible) {
            if (typingRow) return;
            typingRow = document.createElement('div');
            typingRow.className = 'gz-chat-row bot';
            typingRow.innerHTML = `
                <div class="gz-chat-bubble">
                    <div class="gz-chat-typing" aria-label="Bot đang trả lời">
                        <span></span><span></span><span></span>
                    </div>
                </div>
            `;
            messageBox.appendChild(typingRow);
            messageBox.scrollTop = messageBox.scrollHeight;
            return;
        }

        if (typingRow) {
            typingRow.remove();
            typingRow = null;
        }
    }

    function setSendingState(sending) {
        isSending = sending;
        input.disabled = sending;
        sendButton.disabled = sending;
    }

    function initRealtimeStream() {
        if (chatStream) return;
        const user = getCurrentUser();
        const params = new URLSearchParams({
            sessionKey,
            email: user?.email || ''
        });

        chatStream = new EventSource(`/api/chat/stream?${params.toString()}`);
        chatStream.addEventListener('connected', () => {
            chatStreamConnected = true;
        });
        chatStream.addEventListener('message', event => {
            try {
                const payload = JSON.parse(event.data);
                if (!payload || !payload.messageText) return;

                if (payload.senderType === 'user' && payload.requestId && pendingRequestIds.has(payload.requestId)) {
                    pendingRequestIds.delete(payload.requestId);
                    return;
                }

                if (payload.senderType !== 'user') {
                    setTyping(false);
                    if (payload.requestId) {
                        pendingRequestIds.delete(payload.requestId);
                    }
                }

                appendMessage(payload.senderType === 'admin' ? 'bot' : (payload.senderType || 'bot'), payload.messageText);
            } catch (error) {
                console.error('Realtime chat parse error:', error);
            }
        });
        chatStream.onerror = () => {
            chatStreamConnected = false;
        };
    }

    async function loadHistory() {
        const user = getCurrentUser();
        const params = new URLSearchParams({
            sessionKey,
            email: user?.email || ''
        });

        try {
            const response = await fetch(`/api/chat/history?${params.toString()}`);
            const result = await response.json();
            messageBox.innerHTML = '';
            typingRow = null;

            if (result.success && Array.isArray(result.messages) && result.messages.length) {
                result.messages.forEach(item => appendMessage(item.SenderType, item.MessageText));
                return;
            }

            appendMessage('bot', 'Chào bạn, mình có thể giúp gì hôm nay? Bạn cứ hỏi về sản phẩm, đơn hàng, thanh toán QR, OTP hoặc bảo hành nhé.');
        } catch (error) {
            messageBox.innerHTML = '';
            appendMessage('bot', 'Mình chưa kết nối được máy chủ chat. Bạn thử tải lại trang giúp mình nhé.');
        }
    }

    async function sendMessage(text) {
        if (!text || isSending) return;

        const user = getCurrentUser();
        const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        pendingRequestIds.add(requestId);
        appendMessage('user', text);
        input.value = '';
        setSendingState(true);
        setTyping(true);

        try {
            const response = await fetch('/api/chat/message', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    requestId,
                    sessionKey,
                    email: user?.email || '',
                    fullName: user?.name || '',
                    message: text
                })
            });

            const result = await response.json();
            if (!response.ok || !result.success) {
                throw new Error(normalizeIncomingText(result.message || 'Không thể gửi tin nhắn.')); 
            }

            if (!chatStreamConnected) {
                pendingRequestIds.delete(requestId);
                setTyping(false);
                appendMessage('bot', normalizeIncomingText(result.reply || 'Mình đã nhận câu hỏi của bạn.')); 
            }
        } catch (error) {
            pendingRequestIds.delete(requestId);
            setTyping(false);
            appendMessage('bot', `Xin loi, minh dang gap loi khi phan hoi: ${error.message}`);
        } finally {
            setSendingState(false);
            input.focus();
        }
    }

    launcher.addEventListener('click', async () => {
        panel.classList.toggle('open');
        if (panel.classList.contains('open')) {
            initRealtimeStream();
            if (!messageBox.dataset.loaded) {
                await loadHistory();
                messageBox.dataset.loaded = 'true';
            }
            setTimeout(() => input.focus(), 120);
        }
    });

    closeBtn.addEventListener('click', () => panel.classList.remove('open'));

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        await sendMessage(text);
    });

    root.querySelectorAll('.gz-chat-chip').forEach(button => {
        button.addEventListener('click', async () => {
            const question = button.getAttribute('data-question');
            panel.classList.add('open');
            initRealtimeStream();
            if (!messageBox.dataset.loaded) {
                await loadHistory();
                messageBox.dataset.loaded = 'true';
            }
            await sendMessage(question);
        });
    });
})();

