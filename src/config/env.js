const port = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const paymentConfig = {
    bankBin: process.env.BANK_BIN || '',
    bankAccount: process.env.BANK_ACCOUNT || '',
    bankOwner: process.env.BANK_OWNER || '',
    bankName: process.env.BANK_NAME || '',
    bankQrImage: process.env.BANK_QR_IMAGE || ''
};

const mailConfig = {
    user: process.env.MAIL_USER || '',
    pass: process.env.MAIL_PASS || ''
};

const openAiConfig = {
    apiKey: process.env.OPENAI_API_KEY || '',
    model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
    baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1'
};

module.exports = {
    port,
    isProduction,
    paymentConfig,
    mailConfig,
    openAiConfig
};
