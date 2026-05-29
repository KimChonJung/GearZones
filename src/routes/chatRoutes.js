const express = require('express');
const {
    broadcastAdminChatEvent,
    broadcastChatMessage,
    generateChatbotReply,
    getAdminConversations,
    getChatHistory,
    getConversationMessages,
    getOrCreateChatConversation,
    registerAdminChatClient,
    registerChatStreamClient,
    saveChatMessage,
    sendSseEvent,
    unregisterAdminChatClient,
    unregisterChatStreamClient,
    updateConversationSummary
} = require('../services/chatService');

const router = express.Router();

router.get('/api/chat/stream', async (req, res) => {
    const sessionKey = String(req.query.sessionKey || '').trim();
    const email = String(req.query.email || '').trim();
    const chatKey = email || sessionKey;

    if (!chatKey) {
        return res.status(400).json({ success: false, message: 'Thiếu sessionKey hoặc email để mở stream chat.' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    registerChatStreamClient(chatKey, res);
    sendSseEvent(res, 'connected', { success: true, chatKey });

    req.on('close', () => {
        unregisterChatStreamClient(chatKey, res);
    });
});

router.get('/api/admin/chat/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    registerAdminChatClient(res);
    sendSseEvent(res, 'connected', { success: true });

    req.on('close', () => {
        unregisterAdminChatClient(res);
    });
});

router.get('/api/chat/history', async (req, res) => {
    try {
        const sessionKey = String(req.query.sessionKey || '').trim();
        const email = String(req.query.email || '').trim();
        const chatKey = email || sessionKey;

        if (!chatKey) {
            return res.json({ success: true, messages: [] });
        }

        const messages = await getChatHistory(chatKey);
        res.json({ success: true, messages });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.post('/api/chat/message', async (req, res) => {
    try {
        const { sessionKey, email, fullName, message, requestId } = req.body;
        const cleanMessage = String(message || '').trim();
        const chatKey = String(email || sessionKey || '').trim();

        if (!cleanMessage) {
            return res.status(400).json({ success: false, message: 'Vui lòng nhập nội dung tin nhắn.' });
        }

        if (!chatKey) {
            return res.status(400).json({ success: false, message: 'Thiếu định danh phiên chat.' });
        }

        const conversation = await getOrCreateChatConversation({ sessionKey, email, fullName });
        await saveChatMessage({ conversationId: conversation.ConversationID, senderType: 'user', messageText: cleanMessage });

        broadcastChatMessage(chatKey, {
            senderType: 'user',
            messageText: cleanMessage,
            conversationId: conversation.ConversationID,
            requestId: requestId || null
        });

        const botResult = await generateChatbotReply({
            conversationId: conversation.ConversationID,
            sessionKey,
            email,
            fullName,
            message: cleanMessage
        });

        await saveChatMessage({
            conversationId: conversation.ConversationID,
            senderType: 'bot',
            messageText: botResult.reply,
            intent: botResult.intent
        });
        await updateConversationSummary({
            conversationId: conversation.ConversationID,
            lastUserMessage: cleanMessage,
            lastBotMessage: botResult.reply,
            intent: botResult.intent
        });

        const conversationEvent = {
            conversationId: conversation.ConversationID,
            chatKey,
            email: email || null,
            fullName: fullName || null,
            lastUserMessage: cleanMessage,
            lastBotMessage: botResult.reply,
            intent: botResult.intent
        };

        broadcastChatMessage(chatKey, {
            senderType: 'bot',
            messageText: botResult.reply,
            intent: botResult.intent,
            conversationId: conversation.ConversationID,
            requestId: requestId || null
        });
        broadcastAdminChatEvent(conversationEvent);

        res.json({ success: true, conversationId: conversation.ConversationID, reply: botResult.reply, intent: botResult.intent });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.post('/api/admin/chat/conversations/:id/message', async (req, res) => {
    try {
        const conversationId = Number(req.params.id);
        const messageText = String(req.body.message || '').trim();
        const chatKey = String(req.body.chatKey || '').trim();

        if (!messageText) {
            return res.status(400).json({ success: false, message: 'Vui lòng nhập nội dung phản hồi.' });
        }

        await saveChatMessage({ conversationId, senderType: 'admin', messageText });
        await updateConversationSummary({ conversationId, lastBotMessage: messageText, intent: 'admin_reply' });

        if (chatKey) {
            broadcastChatMessage(chatKey, { senderType: 'admin', messageText, conversationId });
        }

        broadcastAdminChatEvent({ conversationId, chatKey, lastBotMessage: messageText, intent: 'admin_reply' });
        res.json({ success: true, message: 'Đã gửi phản hồi cho khách hàng.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.get('/api/admin/chat/conversations', async (req, res) => {
    try {
        const conversations = await getAdminConversations();
        res.json({ success: true, conversations });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.get('/api/admin/chat/conversations/:id/messages', async (req, res) => {
    try {
        const conversationId = Number(req.params.id);
        const messages = await getConversationMessages(conversationId);
        res.json({ success: true, messages });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;
