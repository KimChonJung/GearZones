const express = require('express');
const { connectDb, sql } = require('../config/db');
const { paymentConfig } = require('../config/env');
const { checkoutOtpCache, isUserActive } = require('../services/authService');
const { dispatchLoginOtp } = require('../services/mailService');
const { createEnhancedOrder } = require('../services/orderService');

const router = express.Router();

router.get('/api/payment-config', (req, res) => {
    const { bankName, bankOwner, bankAccount, bankBin, bankQrImage } = paymentConfig;
    res.json({
        success: true,
        payment: {
            bankName,
            bankOwner,
            bankAccount,
            bankBin,
            hasQr: Boolean(bankBin && bankAccount),
            qrImageUrl: bankQrImage || null
        }
    });
});

router.post('/api/checkout/request-otp', async (req, res) => {
    try {
        const { email, shippingAddress, details, paymentMethod, customerNote } = req.body;

        if (!email || !shippingAddress || !Array.isArray(details) || !details.length) {
            return res.status(400).json({ success: false, message: 'Thiếu thông tin để gửi OTP xác nhận thanh toán.' });
        }

        const pool = await connectDb();
        const userResult = await pool.request()
            .input('email', sql.NVarChar, email)
            .query('SELECT UserID, Status FROM Users WHERE Email = @email');

        if (userResult.recordset.length === 0) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản dùng để thanh toán.' });
        }

        if (!isUserActive(userResult.recordset[0].Status)) {
            return res.status(403).json({ success: false, message: 'Tài khoản của bạn hiện đang bị khóa.' });
        }

        const otp = String(Math.floor(100000 + Math.random() * 900000));
        const checkoutToken = require('crypto').randomBytes(16).toString('hex');
        const delivery = await dispatchLoginOtp(email, otp);

        checkoutOtpCache[checkoutToken] = {
            otp,
            payload: { email, shippingAddress, details, paymentMethod, customerNote },
            expiresAt: Date.now() + 5 * 60 * 1000
        };

        res.json({
            success: true,
            checkoutToken,
            otpDelivery: delivery.otpDelivery,
            devOtp: delivery.devOtp,
            message: delivery.otpDelivery === 'email'
                ? 'Mã OTP xác nhận thanh toán đã được gửi về email của bạn.'
                : 'Hệ thống đang dùng OTP dự phòng trong môi trường phát triển.'
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.post('/api/checkout/confirm', async (req, res) => {
    try {
        const { checkoutToken, otp } = req.body;
        const cacheEntry = checkoutOtpCache[checkoutToken];

        if (!checkoutToken || !otp || !cacheEntry) {
            return res.status(400).json({ success: false, message: 'Phiên xác nhận thanh toán không hợp lệ.' });
        }

        if (Date.now() > cacheEntry.expiresAt) {
            delete checkoutOtpCache[checkoutToken];
            return res.status(410).json({ success: false, message: 'Mã OTP đã hết hạn. Vui lòng yêu cầu mã mới.' });
        }

        if (String(cacheEntry.otp) !== String(otp).trim()) {
            return res.status(401).json({ success: false, message: 'Mã OTP bạn nhập chưa chính xác.' });
        }

        const result = await createEnhancedOrder(cacheEntry.payload);
        delete checkoutOtpCache[checkoutToken];
        res.json(result);
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.post('/api/checkout-legacy-disabled', (req, res) => {
    res.status(410).json({ success: false, message: 'Luồng checkout cũ đã bị vô hiệu hóa.' });
});

router.post('/api/checkout', async (req, res) => {
    try {
        const result = await createEnhancedOrder(req.body || {});
        res.json({
            success: true,
            message: result.paymentMethod === 'BANK'
                ? 'Đơn hàng chuyển khoản đã được tạo thành công.'
                : 'Đơn hàng COD đã được tạo thành công.',
            ...result
        });
    } catch (error) {
        const statusCode = /Vui lòng|Không tìm thấy|Tài khoản|Giỏ hàng|Dữ liệu/.test(error.message) ? 400 : 500;
        res.status(statusCode).json({
            success: false,
            message: error.message || 'Không thể tạo đơn hàng. Vui lòng thử lại sau.'
        });
    }
});

module.exports = router;
