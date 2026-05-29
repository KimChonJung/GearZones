const { connectDb, sql } = require('../config/db');
const { openAiConfig, paymentConfig } = require('../config/env');

const chatClients = new Map();
const adminChatClients = new Set();

const CATEGORY_METADATA = {
    0: { label: 'san pham noi bat', page: '/index.html', keywords: ['trang chu', 'noi bat', 'home'] },
    1: { label: 'chuot gaming', page: '/Chuot.html', keywords: ['chuot', 'mouse'] },
    2: { label: 'ban phim', page: '/Banphim.html', keywords: ['ban phim', 'keyboard'] },
    3: { label: 'tai nghe', page: '/Tainghe.html', keywords: ['tai nghe', 'headset'] },
    4: { label: 'phu kien khac', page: '/phukienkhac.html', keywords: ['phu kien', 'accessory', 'phu kien khac'] }
};

const GREETING_KEYWORDS = ['xin chao', 'chao', 'hello', 'hi', 'alo'];
const ORDER_KEYWORDS = ['don hang', 'order', 'ma don', 'tinh trang don', 'trang thai don'];
const OTP_KEYWORDS = ['otp', 'ma xac thuc', 'xac thuc', 'quen mat khau', 'doi mat khau', 'dang nhap'];
const PAYMENT_KEYWORDS = ['thanh toan', 'qr', 'chuyen khoan', 'banking', 'cod', 'tra truoc'];
const WARRANTY_KEYWORDS = ['bao hanh', 'doi tra', 'hoan tien', 'loi san pham'];
const SHIPPING_KEYWORDS = ['giao hang', 'van chuyen', 'ship', 'nhan hang', 'phi ship'];
const HUMAN_KEYWORDS = ['nhan vien', 'admin', 'tu van vien', 'nguoi that', 'ho tro truc tiep'];
const PRODUCT_KEYWORDS = ['san pham', 'goi y', 'tu van', 'nen mua', 'gia', 're hon', 'gaming', 'mouse', 'keyboard', 'headset', 'chuot', 'ban phim', 'tai nghe', 'phu kien'];
const STOP_WORDS = new Set(['toi', 'minh', 'cho', 'xin', 'duoc', 'voi', 've', 'la', 'nhung', 'mot', 'mau', 'cai', 'co', 'khong', 'nao', 'nhe', 'giup', 'tu', 'van', 'goi', 'y', 'san', 'pham', 'gia', 'duoi', 'tren', 'tam', 'khoang', 'loai', 'gaming']);

function normalizeChatText(text) {
    return String(text || '').replace(/\s+/g, ' ').trim();
}

function toSearchableText(text) {
    return normalizeChatText(text)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/Đ/g, 'D')
        .toLowerCase();
}

function containsAny(text, keywords) {
    return keywords.some((keyword) => text.includes(keyword));
}

function formatCurrency(value) {
    return `${Number(value || 0).toLocaleString('vi-VN')} VND`;
}

function formatDate(value) {
    if (!value) return 'khong ro thoi gian';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'khong ro thoi gian';
    return date.toLocaleString('vi-VN');
}

function parseMoneyValue(rawNumber, unit = '') {
    const normalized = String(rawNumber || '').replace(/\./g, '').replace(',', '.');
    const amount = Number(normalized);

    if (!Number.isFinite(amount)) {
        return null;
    }

    if (['tr', 'trieu', 'm', 'cu'].includes(unit)) {
        return Math.round(amount * 1000000);
    }

    if (['k', 'nghin', 'ngan'].includes(unit)) {
        return Math.round(amount * 1000);
    }

    if (amount < 1000) {
        return Math.round(amount * 1000);
    }

    return Math.round(amount);
}

function extractPriceRange(text) {
    const searchable = toSearchableText(text);
    const betweenMatch = searchable.match(/tu\s+(\d+[\d.,]*)\s*(tr|trieu|m|k|nghin|ngan)?\s+(?:den|toi)\s+(\d+[\d.,]*)\s*(tr|trieu|m|k|nghin|ngan)?/);
    if (betweenMatch) {
        const min = parseMoneyValue(betweenMatch[1], betweenMatch[2]);
        const max = parseMoneyValue(betweenMatch[3], betweenMatch[4]);
        return { min, max };
    }

    const maxMatch = searchable.match(/(?:duoi|toi da|toi|re hon|khong qua)\s+(\d+[\d.,]*)\s*(tr|trieu|m|k|nghin|ngan)?/);
    if (maxMatch) {
        return { min: null, max: parseMoneyValue(maxMatch[1], maxMatch[2]) };
    }

    const exactMatch = searchable.match(/(\d+[\d.,]*)\s*(tr|trieu|m|k|nghin|ngan)/);
    if (exactMatch && containsAny(searchable, ['gia', 'tam', 'khoang', 'budget', 'duoi', 'toi'])) {
        return { min: null, max: parseMoneyValue(exactMatch[1], exactMatch[2]) };
    }

    return { min: null, max: null };
}

function detectCategoryIdFromText(text) {
    const searchable = toSearchableText(text);
    const matchedEntry = Object.entries(CATEGORY_METADATA).find(([, meta]) => containsAny(searchable, meta.keywords));
    return matchedEntry ? Number(matchedEntry[0]) : null;
}

function extractKeywordTerms(text) {
    return toSearchableText(text)
        .split(/[^a-z0-9]+/)
        .map((term) => term.trim())
        .filter((term) => term && term.length >= 2 && !STOP_WORDS.has(term))
        .slice(0, 5);
}

function shouldUseOpenAi() {
    return Boolean(openAiConfig.apiKey && openAiConfig.model);
}

function sanitizeMessageForPrompt(text, limit = 500) {
    return normalizeChatText(text).slice(0, limit);
}

function detectPrimaryIntent(message, combinedContext = '') {
    const searchable = toSearchableText(`${combinedContext} ${message}`);

    if (containsAny(searchable, GREETING_KEYWORDS)) return 'greeting';
    if (containsAny(searchable, ORDER_KEYWORDS)) return 'order_lookup';
    if (containsAny(searchable, OTP_KEYWORDS)) return 'otp_help';
    if (containsAny(searchable, PAYMENT_KEYWORDS)) return 'payment_help';
    if (containsAny(searchable, WARRANTY_KEYWORDS)) return 'warranty_help';
    if (containsAny(searchable, SHIPPING_KEYWORDS)) return 'shipping_help';
    if (containsAny(searchable, HUMAN_KEYWORDS)) return 'handoff';
    if (
        detectCategoryIdFromText(searchable) !== null
        || containsAny(searchable, PRODUCT_KEYWORDS)
        || containsAny(searchable, ['re hon', 'cao cap', 'con hang', 'mau nao', 'goi y', 'nen mua'])
    ) {
        return 'product_search';
    }

    return 'fallback';
}

async function ensureChatTables() {
    const pool = await connectDb();
    await pool.request().query(`
        IF OBJECT_ID('dbo.ChatConversations', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.ChatConversations (
                ConversationID INT IDENTITY(1,1) PRIMARY KEY,
                ChatKey NVARCHAR(150) NOT NULL,
                Email NVARCHAR(255) NULL,
                FullName NVARCHAR(255) NULL,
                LastUserMessage NVARCHAR(1000) NULL,
                LastBotMessage NVARCHAR(2000) NULL,
                LastIntent NVARCHAR(100) NULL,
                CreatedAt DATETIME NOT NULL DEFAULT GETDATE(),
                UpdatedAt DATETIME NOT NULL DEFAULT GETDATE()
            );
            CREATE UNIQUE INDEX UX_ChatConversations_ChatKey ON dbo.ChatConversations(ChatKey);
        END
    `);

    await pool.request().query(`
        IF OBJECT_ID('dbo.ChatMessages', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.ChatMessages (
                MessageID INT IDENTITY(1,1) PRIMARY KEY,
                ConversationID INT NOT NULL,
                SenderType NVARCHAR(20) NOT NULL,
                MessageText NVARCHAR(2000) NOT NULL,
                Intent NVARCHAR(100) NULL,
                CreatedAt DATETIME NOT NULL DEFAULT GETDATE(),
                CONSTRAINT FK_ChatMessages_Conversation
                    FOREIGN KEY (ConversationID) REFERENCES dbo.ChatConversations(ConversationID)
            );
        END
    `);
}

async function getOrCreateChatConversation({ sessionKey, email, fullName }) {
    await ensureChatTables();
    const chatKey = String(email || sessionKey || '').trim();

    if (!chatKey) {
        throw new Error('Thiếu định danh phiên chat.');
    }

    const pool = await connectDb();
    const existing = await pool.request()
        .input('chatKey', sql.NVarChar, chatKey)
        .query(`
            SELECT TOP 1 ConversationID, ChatKey, Email, FullName
            FROM ChatConversations
            WHERE ChatKey = @chatKey
        `);

    if (existing.recordset[0]) {
        return existing.recordset[0];
    }

    const created = await pool.request()
        .input('chatKey', sql.NVarChar, chatKey)
        .input('email', sql.NVarChar, email || null)
        .input('fullName', sql.NVarChar, fullName || null)
        .query(`
            INSERT INTO ChatConversations (ChatKey, Email, FullName)
            OUTPUT INSERTED.ConversationID, INSERTED.ChatKey, INSERTED.Email, INSERTED.FullName
            VALUES (@chatKey, @email, @fullName)
        `);

    return created.recordset[0];
}

async function saveChatMessage({ conversationId, senderType, messageText, intent = null }) {
    const pool = await connectDb();
    await pool.request()
        .input('conversationId', sql.Int, conversationId)
        .input('senderType', sql.NVarChar, senderType)
        .input('messageText', sql.NVarChar, messageText)
        .input('intent', sql.NVarChar, intent)
        .query(`
            INSERT INTO ChatMessages (ConversationID, SenderType, MessageText, Intent)
            VALUES (@conversationId, @senderType, @messageText, @intent)
        `);
}

async function updateConversationSummary({ conversationId, lastUserMessage, lastBotMessage, intent }) {
    const pool = await connectDb();
    await pool.request()
        .input('conversationId', sql.Int, conversationId)
        .input('lastUserMessage', sql.NVarChar, lastUserMessage || null)
        .input('lastBotMessage', sql.NVarChar, lastBotMessage || null)
        .input('intent', sql.NVarChar, intent || null)
        .query(`
            UPDATE ChatConversations
            SET LastUserMessage = COALESCE(@lastUserMessage, LastUserMessage),
                LastBotMessage = COALESCE(@lastBotMessage, LastBotMessage),
                LastIntent = COALESCE(@intent, LastIntent),
                UpdatedAt = GETDATE()
            WHERE ConversationID = @conversationId
        `);
}

async function fetchLatestUserOrdersForChat(email) {
    if (!email) {
        return [];
    }

    const pool = await connectDb();
    const result = await pool.request()
        .input('email', sql.NVarChar, email)
        .query(`
            SELECT TOP 5 o.OrderID, o.Status, o.TotalAmount, o.PaymentStatus, o.PaymentMethod, o.OrderDate
            FROM Orders o
            JOIN Users u ON o.UserID = u.UserID
            WHERE u.Email = @email
            ORDER BY o.OrderID DESC
        `);

    return result.recordset;
}

async function getRecentConversationContext(conversationId, limit = 6) {
    if (!conversationId) {
        return [];
    }

    const pool = await connectDb();
    const result = await pool.request()
        .input('conversationId', sql.Int, conversationId)
        .input('limit', sql.Int, limit)
        .query(`
            SELECT TOP (@limit) MessageID, SenderType, MessageText, Intent, CreatedAt
            FROM ChatMessages
            WHERE ConversationID = @conversationId
            ORDER BY MessageID DESC
        `);

    return result.recordset.reverse();
}

async function fetchProductsByFilters({ limit = 5, categoryId = null, keywordTerms = [], priceMin = null, priceMax = null, sort = 'newest' } = {}) {
    const pool = await connectDb();
    const request = pool.request().input('limit', sql.Int, limit);
    const conditions = [];

    if (categoryId !== null && Number.isFinite(Number(categoryId))) {
        request.input('categoryId', sql.Int, Number(categoryId));
        conditions.push('CategoryID = @categoryId');
    }

    if (Number.isFinite(Number(priceMin))) {
        request.input('priceMin', sql.Decimal(18, 2), Number(priceMin));
        conditions.push('Price >= @priceMin');
    }

    if (Number.isFinite(Number(priceMax))) {
        request.input('priceMax', sql.Decimal(18, 2), Number(priceMax));
        conditions.push('Price <= @priceMax');
    }

    if (keywordTerms.length) {
        const termConditions = [];
        keywordTerms.forEach((term, index) => {
            const key = `term${index}`;
            request.input(key, sql.NVarChar, `%${term}%`);
            termConditions.push(`(LOWER(ProductName) LIKE @${key} OR LOWER(ISNULL(Description, '')) LIKE @${key})`);
        });
        conditions.push(`(${termConditions.join(' OR ')})`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const orderClause = sort === 'price_asc'
        ? 'ORDER BY Price ASC, Stock DESC, ProductID DESC'
        : sort === 'price_desc'
            ? 'ORDER BY Price DESC, Stock DESC, ProductID DESC'
            : 'ORDER BY Stock DESC, ProductID DESC';

    const result = await request.query(`
        SELECT TOP (@limit) ProductID, ProductName, Description, Price, Stock, CategoryID, ImageURL
        FROM Products
        ${whereClause}
        ${orderClause}
    `);

    return result.recordset;
}

async function fetchProductsForChat(limit = 6) {
    return fetchProductsByFilters({ limit, sort: 'newest' });
}

async function findRelevantProductsForChat(message, historyText = '') {
    const combinedText = `${message} ${historyText}`.trim();
    const categoryId = detectCategoryIdFromText(combinedText);
    const { min, max } = extractPriceRange(message);
    const keywordTerms = extractKeywordTerms(message);
    const searchable = toSearchableText(message);
    const sort = containsAny(searchable, ['re hon', 'gia re', 'duoi', 'tiet kiem']) || max
        ? 'price_asc'
        : containsAny(searchable, ['cao cap', 'premium', 'manh'])
            ? 'price_desc'
            : 'newest';

    let products = await fetchProductsByFilters({
        limit: 5,
        categoryId,
        keywordTerms,
        priceMin: min,
        priceMax: max,
        sort
    });

    if (!products.length && categoryId !== null) {
        products = await fetchProductsByFilters({ limit: 5, categoryId, sort });
    }

    return { products, categoryId, priceRange: { min, max } };
}

function buildProductReplyLines(products) {
    return products.map((product) => {
        const categoryMeta = CATEGORY_METADATA[Number(product.CategoryID)] || null;
        const stockText = Number(product.Stock || 0) > 0 ? `con ${Number(product.Stock || 0)} sp` : 'tam het hang';
        const linkText = categoryMeta?.page ? ` | xem: ${categoryMeta.page}` : '';
        return `- ${product.ProductName}: ${formatCurrency(product.Price)}, ${stockText}${linkText}`;
    });
}

function buildGreetingReply(fullName) {
    const nameText = fullName ? ` ${String(fullName).trim()}` : '';
    return `Chao${nameText}! Minh co the ho tro ban ve san pham, don hang, OTP, thanh toan QR, bao hanh va giao hang. Ban cu noi nhu: "goi y chuot gaming duoi 500k" hoac "kiem tra don hang gan nhat".`;
}

function buildOtpReply() {
    return [
        'He thong hien ho tro OTP cho dang nhap va quen mat khau.',
        '- Dang nhap: nhap email va mat khau, neu dung he thong se gui OTP de xac thuc.',
        '- Quen mat khau: vao man hinh reset mat khau, nhap email de nhan OTP.',
        '- Neu khong thay email OTP, hay kiem tra muc Spam hoac thu lai sau it phut.'
    ].join('\n');
}

function buildPaymentReply() {
    const lines = [
        'Ban co the thanh toan COD hoac chuyen khoan/QR tuy theo don hang.',
        '- QR/chuyen khoan: sau khi dat hang, he thong hien thong tin tai khoan de ban chuyen khoan.',
        '- COD: thanh toan khi nhan hang neu don hang ho tro.'
    ];

    if (paymentConfig.bankName || paymentConfig.bankOwner || paymentConfig.bankAccount) {
        lines.push(`- Ngan hang: ${paymentConfig.bankName || 'dang cap nhat'}`);
        lines.push(`- Chu tai khoan: ${paymentConfig.bankOwner || 'dang cap nhat'}`);
        lines.push(`- So tai khoan: ${paymentConfig.bankAccount || 'dang cap nhat'}`);
    }

    if (paymentConfig.bankQrImage) {
        lines.push(`- QR tham khao: ${paymentConfig.bankQrImage}`);
    }

    lines.push('Sau khi chuyen khoan, trang thai thanh toan se chuyen sang cho xac nhan chuyen khoan roi den da thanh toan khi admin doi soat.');
    return lines.join('\n');
}

function buildWarrantyReply() {
    return [
        'Ve bao hanh/doi tra, minh goi y ban giu lai hop, phu kien va thong tin don hang de doi chieu nhanh hon.',
        '- Neu san pham loi khi nhan: lien he admin som de duoc huong dan doi tra.',
        '- Neu can kiem tra tinh trang don: ban co the hoi "kiem tra don hang gan nhat" ngay trong khung chat.',
        '- Neu can nguoi ho tro truc tiep, hay de lai van de cu the de admin phan hoi qua realtime chat.'
    ].join('\n');
}

function buildShippingReply() {
    return [
        'Thong tin van chuyen thuong duoc xac nhan sau khi don hang tao thanh cong.',
        '- Hay kiem tra dung dia chi nhan hang truoc khi dat don.',
        '- Neu ban da dat hang, minh co the giup kiem tra trang thai don gan nhat.',
        '- Neu can chinh sua thong tin giao hang, hay nhan cho admin som nhat co the.'
    ].join('\n');
}

function buildHumanReply() {
    return 'Minh da san de ho tro truoc, va admin co the tiep nhan ngay tren kenh chat nay. Ban hay gui ro van de, ma don hoac san pham ban dang quan tam de minh chuyen tiep de hon.';
}

function buildOrdersReply(orders) {
    return `Day la cac don gan nhat cua ban:\n${orders.map((order) => `- Don #${order.OrderID}: ${order.Status || 'dang xu ly'}, thanh toan ${order.PaymentStatus || 'chua cap nhat'}, hinh thuc ${order.PaymentMethod || 'chua ro'}, tong ${formatCurrency(order.TotalAmount)}, tao luc ${formatDate(order.OrderDate)}`).join('\n')}`;
}

function buildProductReply({ products, categoryId, priceRange }) {
    const categoryMeta = categoryId !== null ? CATEGORY_METADATA[Number(categoryId)] : null;
    const introParts = ['Minh tim thay mot vai lua chon phu hop'];

    if (categoryMeta?.label) {
        introParts.push(`trong nhom ${categoryMeta.label}`);
    }

    if (priceRange.max) {
        introParts.push(`tam gia toi da ${formatCurrency(priceRange.max)}`);
    }

    const lines = [`${introParts.join(' ')}:`];
    lines.push(...buildProductReplyLines(products));

    if (categoryMeta?.page) {
        lines.push(`Ban co the mo nhanh danh muc tai: ${categoryMeta.page}`);
    }

    lines.push('Neu muon, minh co the loc tiep theo tam gia, nhu cau gaming/van phong hoac uu tien hang con ton kho.');
    return lines.join('\n');
}

function buildFallbackReply(products) {
    return [
        'Minh chua xac dinh ro yeu cau, nhung day la vai san pham moi de ban tham khao:',
        ...buildProductReplyLines(products),
        'Ban co the hoi cu the hon, vi du: "chuot gaming duoi 500k", "thanh toan QR the nao", "kiem tra don hang".'
    ].join('\n');
}

async function generateRuleBasedChatbotReply({ conversationId, email, fullName, message }) {
    const normalized = normalizeChatText(message);
    const searchable = toSearchableText(message);

    if (!normalized) {
        return { reply: 'Vui long nhap noi dung can ho tro.', intent: 'empty' };
    }

    const recentMessages = await getRecentConversationContext(conversationId);
    const historyText = recentMessages
        .filter((item) => item.SenderType !== 'bot')
        .map((item) => item.MessageText)
        .join(' ');
    const combinedContext = `${historyText} ${message}`.trim();
    const intent = detectPrimaryIntent(message, combinedContext);

    if (intent === 'greeting') {
        return { reply: buildGreetingReply(fullName), intent };
    }

    if (intent === 'order_lookup') {
        if (!email) {
            return { reply: 'Ban hay dang nhap de minh co the tra cuu don hang chinh xac theo tai khoan cua ban.', intent: 'order_lookup_login_required' };
        }

        const orders = await fetchLatestUserOrdersForChat(email);
        if (!orders.length) {
            return { reply: 'Hien chua tim thay don hang nao gan voi tai khoan nay.', intent };
        }

        return { reply: buildOrdersReply(orders), intent };
    }

    if (intent === 'otp_help') {
        return { reply: buildOtpReply(), intent };
    }

    if (intent === 'payment_help') {
        return { reply: buildPaymentReply(), intent };
    }

    if (intent === 'warranty_help') {
        return { reply: buildWarrantyReply(), intent };
    }

    if (intent === 'shipping_help') {
        return { reply: buildShippingReply(), intent };
    }

    if (intent === 'handoff') {
        return { reply: buildHumanReply(), intent };
    }

    if (intent === 'product_search') {
        const productSearch = await findRelevantProductsForChat(message, historyText);
        if (productSearch.products.length) {
            return { reply: buildProductReply(productSearch), intent };
        }

        const categoryId = detectCategoryIdFromText(combinedContext);
        if (categoryId !== null) {
            return {
                reply: `Minh chua tim thay san pham dung voi bo loc hien tai. Ban thu noi ro hon ve tam gia hoac nhu cau, hoac mo danh muc nay de xem them: ${CATEGORY_METADATA[categoryId].page}`,
                intent: 'product_search_empty'
            };
        }
    }

    const latestProducts = await fetchProductsForChat();
    return { reply: buildFallbackReply(latestProducts), intent: 'fallback' };
}

function buildSystemInstructions() {
    return [
        'You are the Gearzone shopping assistant for a Vietnamese ecommerce site.',
        'Reply in natural Vietnamese without markdown tables.',
        'Use only the provided context and facts. Do not invent prices, order states, policies, or links.',
        'If factual data is missing, say so clearly and ask a short follow-up question or suggest contacting admin.',
        'Keep answers concise, helpful, and commerce-oriented.',
        'When recommending products, mention only products present in the provided context.',
        'When the user asks about orders, never guess. Only use actual order data from context.',
        'If admin support is needed, mention that admin can continue in this chat.'
    ].join(' ');
}

function summarizeRecentMessages(messages) {
    return messages.slice(-6).map((item) => `${item.SenderType}: ${sanitizeMessageForPrompt(item.MessageText, 240)}`).join('\n');
}

async function buildHybridContext({ conversationId, email, fullName, message }) {
    const recentMessages = await getRecentConversationContext(conversationId);
    const historyText = recentMessages.filter((item) => item.SenderType !== 'bot').map((item) => item.MessageText).join(' ');
    const combinedContext = `${historyText} ${message}`.trim();
    const intent = detectPrimaryIntent(message, combinedContext);

    const facts = {
        user: {
            email: email || null,
            fullName: fullName || null,
            isLoggedIn: Boolean(email)
        },
        intent,
        recentMessages: recentMessages.map((item) => ({
            senderType: item.SenderType,
            messageText: sanitizeMessageForPrompt(item.MessageText, 240),
            createdAt: item.CreatedAt
        })),
        payment: {
            bankName: paymentConfig.bankName || null,
            bankOwner: paymentConfig.bankOwner || null,
            bankAccount: paymentConfig.bankAccount || null,
            bankQrImage: paymentConfig.bankQrImage || null
        },
        policies: {
            otp: [
                'Dang nhap dung email + mat khau se yeu cau OTP de xac thuc.',
                'Quen mat khau co the nhan OTP qua email.',
                'Neu khong thay OTP, hay kiem tra muc Spam hoac thu lai sau it phut.'
            ],
            warranty: [
                'Nen giu hop, phu kien va thong tin don hang de doi chieu.',
                'Neu san pham loi khi nhan, hay lien he admin som de duoc huong dan doi tra.'
            ],
            shipping: [
                'Thong tin giao hang duoc xac nhan sau khi don tao thanh cong.',
                'Neu can sua dia chi giao hang, hay nhan cho admin som nhat.'
            ]
        }
    };

    if (intent === 'order_lookup' && email) {
        facts.orders = await fetchLatestUserOrdersForChat(email);
    }

    if (intent === 'product_search' || intent === 'fallback') {
        const productSearch = await findRelevantProductsForChat(message, historyText);
        facts.productSearch = {
            categoryId: productSearch.categoryId,
            categoryLabel: productSearch.categoryId !== null ? CATEGORY_METADATA[productSearch.categoryId]?.label || null : null,
            categoryPage: productSearch.categoryId !== null ? CATEGORY_METADATA[productSearch.categoryId]?.page || null : null,
            priceRange: productSearch.priceRange,
            products: productSearch.products
        };

        if (!productSearch.products.length && intent === 'fallback') {
            facts.latestProducts = await fetchProductsForChat();
        }
    }

    return {
        intent,
        recentMessages,
        facts,
        combinedContext
    };
}

function buildOpenAiInput({ fullName, message, hybridContext }) {
    const greeting = fullName ? `Ten khach: ${fullName}` : 'Ten khach: chua ro';
    const contextPayload = JSON.stringify(hybridContext.facts, null, 2);

    return [
        'Hay tra loi dua tren thong tin cua shop ben duoi.',
        greeting,
        `Tin nhan hien tai: ${sanitizeMessageForPrompt(message, 400)}`,
        hybridContext.recentMessages.length ? `Hoi thoai gan day:\n${summarizeRecentMessages(hybridContext.recentMessages)}` : 'Hoi thoai gan day: khong co',
        `Ngu canh va du lieu shop:\n${contextPayload}`
    ].join('\n\n');
}

function extractOpenAiText(payload) {
    if (typeof payload?.output_text === 'string' && payload.output_text.trim()) {
        return payload.output_text.trim();
    }

    const outputItems = Array.isArray(payload?.output) ? payload.output : [];
    for (const item of outputItems) {
        const contents = Array.isArray(item?.content) ? item.content : [];
        for (const content of contents) {
            if (content?.type === 'output_text' && content.text) {
                return String(content.text).trim();
            }
            if (content?.type === 'text' && content.text) {
                return String(content.text).trim();
            }
        }
    }

    return '';
}

async function callOpenAiResponse({ fullName, message, hybridContext }) {
    const response = await fetch(`${openAiConfig.baseUrl.replace(/\/$/, '')}/responses`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${openAiConfig.apiKey}`
        },
        body: JSON.stringify({
            model: openAiConfig.model,
            instructions: buildSystemInstructions(),
            input: buildOpenAiInput({ fullName, message, hybridContext })
        })
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
        const apiMessage = payload?.error?.message || `OpenAI request failed with status ${response.status}`;
        throw new Error(apiMessage);
    }

    const text = extractOpenAiText(payload);
    if (!text) {
        throw new Error('OpenAI response did not contain readable text.');
    }

    return text;
}

async function generateChatbotReply({ conversationId, email, fullName, message }) {
    const fallbackResult = await generateRuleBasedChatbotReply({ conversationId, email, fullName, message });

    if (!shouldUseOpenAi()) {
        return fallbackResult;
    }

    try {
        const hybridContext = await buildHybridContext({ conversationId, email, fullName, message });
        const aiReply = await callOpenAiResponse({ fullName, message, hybridContext });
        return {
            reply: aiReply,
            intent: `${hybridContext.intent}_openai`
        };
    } catch (error) {
        console.error('OpenAI chat fallback triggered:', error.message);
        return fallbackResult;
    }
}

function sendSseEvent(res, event, data) {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function registerChatStreamClient(chatKey, res) {
    if (!chatClients.has(chatKey)) {
        chatClients.set(chatKey, new Set());
    }
    chatClients.get(chatKey).add(res);
}

function unregisterChatStreamClient(chatKey, res) {
    const clients = chatClients.get(chatKey);
    if (!clients) {
        return;
    }
    clients.delete(res);
    if (!clients.size) {
        chatClients.delete(chatKey);
    }
}

function broadcastChatMessage(chatKey, payload) {
    const clients = chatClients.get(chatKey);
    if (!clients) {
        return;
    }
    for (const client of clients) {
        sendSseEvent(client, 'message', payload);
    }
}

function registerAdminChatClient(res) {
    adminChatClients.add(res);
}

function unregisterAdminChatClient(res) {
    adminChatClients.delete(res);
}

function broadcastAdminChatEvent(payload) {
    for (const client of adminChatClients) {
        sendSseEvent(client, 'conversation', payload);
    }
}

async function getChatHistory(chatKey) {
    await ensureChatTables();
    const pool = await connectDb();
    const result = await pool.request()
        .input('chatKey', sql.NVarChar, chatKey)
        .query(`
            SELECT m.MessageID, m.SenderType, m.MessageText, m.Intent, m.CreatedAt
            FROM ChatMessages m
            JOIN ChatConversations c ON m.ConversationID = c.ConversationID
            WHERE c.ChatKey = @chatKey
            ORDER BY m.MessageID ASC
        `);

    return result.recordset;
}

async function getAdminConversations() {
    await ensureChatTables();
    const pool = await connectDb();
    const result = await pool.request().query(`
        SELECT ConversationID, ChatKey, Email, FullName, LastUserMessage, LastBotMessage, LastIntent, CreatedAt, UpdatedAt
        FROM ChatConversations
        ORDER BY UpdatedAt DESC, ConversationID DESC
    `);

    return result.recordset;
}

async function getConversationMessages(conversationId) {
    await ensureChatTables();
    const pool = await connectDb();
    const result = await pool.request()
        .input('conversationId', sql.Int, conversationId)
        .query(`
            SELECT MessageID, SenderType, MessageText, Intent, CreatedAt
            FROM ChatMessages
            WHERE ConversationID = @conversationId
            ORDER BY MessageID ASC
        `);

    return result.recordset;
}

module.exports = {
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
};
