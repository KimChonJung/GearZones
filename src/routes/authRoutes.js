const express = require('express');
const {
    createLoginOtpFlow,
    createPasswordResetOtp,
    findUserByEmail,
    isUserActive,
    registerUser,
    resetPassword,
    verifyLoginOtp
} = require('../services/authService');

const router = express.Router();

router.post('/register', async (req, res) => {
    try {
        const { fullName, email, password } = req.body;
        await registerUser({ fullName, email, password });
        res.json({ success: true, message: 'Đăng ký tài khoản thành công!' });
    } catch (error) {
        const status = /đã được sử dụng/i.test(error.message) ? 400 : 500;
        res.status(status).json({ success: false, message: error.message });
    }
});

router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;
        const delivery = await createLoginOtpFlow({ email, password });
        res.json({ success: true, otpRequired: true, otpDelivery: delivery.otpDelivery, devOtp: delivery.devOtp, message: delivery.message });
    } catch (error) {
        const status = /không tìm thấy|không đúng|bị khóa/i.test(error.message) ? 400 : 500;
        res.status(status).json({ success: false, message: error.message });
    }
});

router.post('/verify-2fa', async (req, res) => {
    try {
        const { email, otp } = req.body;
        const result = await verifyLoginOtp({ email, otp });
        res.json({ success: true, message: 'Đăng nhập thành công.', ...result });
    } catch (error) {
        const status = /Phiên|OTP/i.test(error.message) ? 400 : 500;
        res.status(status).json({ success: false, message: error.message });
    }
});

router.post('/login-monitored', async (req, res) => {
    try {
        const { email, password } = req.body;
        const delivery = await createLoginOtpFlow({ email, password, req, attemptType: 'LOGIN_MONITORED' });
        res.json({ success: true, otpRequired: true, otpDelivery: delivery.otpDelivery, devOtp: delivery.devOtp, message: delivery.message });
    } catch (error) {
        const status = /không tìm thấy|không đúng|bị khóa/i.test(error.message) ? 400 : 500;
        res.status(status).json({ success: false, message: error.message });
    }
});

router.post('/verify-2fa-monitored', async (req, res) => {
    try {
        const { email, otp } = req.body;
        const result = await verifyLoginOtp({ email, otp, req, attemptType: 'LOGIN_MONITORED' });
        res.json({ success: true, message: 'Đăng nhập thành công.', ...result });
    } catch (error) {
        const status = /Phiên|OTP/i.test(error.message) ? 400 : 500;
        res.status(status).json({ success: false, message: error.message });
    }
});

router.post('/forgot-password-request', async (req, res) => {
    try {
        const { email } = req.body;
        const result = await createPasswordResetOtp(email);
        res.json({ success: true, otpDelivery: result.otpDelivery, devOtp: result.devOtp, resetToken: result.resetToken, message: result.message });
    } catch (error) {
        const status = /không tìm thấy/i.test(error.message) ? 404 : 500;
        res.status(status).json({ success: false, message: error.message });
    }
});

router.post('/forgot-password-reset', async (req, res) => {
    try {
        const { email, otp, newPassword } = req.body;
        await resetPassword({ email, otp, newPassword });
        res.json({ success: true, message: 'Đặt lại mật khẩu thành công.' });
    } catch (error) {
        const status = /OTP|Yêu cầu/i.test(error.message) ? 400 : 500;
        res.status(status).json({ success: false, message: error.message });
    }
});

router.post('/auth/check-status', async (req, res) => {
    try {
        const { email } = req.body;
        if (!email) {
            return res.status(400).json({ success: false, message: 'Thiếu email để kiểm tra trạng thái tài khoản.' });
        }

        const user = await findUserByEmail(email);
        if (!user) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
        }

        res.json({
            success: true,
            email: user.Email,
            fullName: user.FullName,
            status: isUserActive(user.Status) ? 'active' : 'locked',
            active: isUserActive(user.Status)
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;
