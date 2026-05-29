const nodemailer = require('nodemailer');
const { isProduction, mailConfig } = require('../config/env');

const transporter = (mailConfig.user && mailConfig.pass)
    ? nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: {
            user: mailConfig.user,
            pass: mailConfig.pass
        }
    })
    : null;

function getMailConfigError() {
    if (!mailConfig.user || !mailConfig.pass) {
        return 'Chưa cấu hình MAIL_USER và MAIL_PASS trong file .env.';
    }

    return null;
}

async function sendMail({ to, subject, html, devLabel }) {
    const mailConfigError = getMailConfigError();

    if (!mailConfigError) {
        try {
            await transporter.sendMail({
                from: mailConfig.user,
                to,
                subject,
                html
            });

            return { otpDelivery: 'email' };
        } catch (error) {
            if (error && (error.responseCode === 535 || error.code === 'EAUTH')) {
                throw new Error(
                    'Gmail từ chối xác thực. Vui lòng kiểm tra lại MAIL_USER, MAIL_PASS hoặc App Password của Gmail.'
                );
            }

            throw error;
        }
    }

    if (isProduction) {
        throw new Error(mailConfigError);
    }

    console.warn(`[${devLabel}] Mail chưa cấu hình, dùng OTP dự phòng.`);
    return { otpDelivery: 'dev' };
}

async function dispatchLoginOtp(email, otp) {
    const delivery = await sendMail({
        to: email,
        subject: 'Mã xác thực GEAR ZONE',
        html: `
            <div style="font-family: Arial, sans-serif; padding: 20px; color: #18181b;">
                <h2>Mã OTP của bạn là: <span style="color: #f97316;">${otp}</span></h2>
                <p>Mã có hiệu lực trong 5 phút. Vui lòng không chia sẻ mã này.</p>
            </div>
        `,
        devLabel: `DEV OTP ${email}: ${otp}`
    });

    return {
        ...delivery,
        devOtp: delivery.otpDelivery === 'dev' ? otp : undefined,
        message: delivery.otpDelivery === 'email'
            ? 'Mã OTP đã được gửi về email của bạn.'
            : 'Mail chưa cấu hình, hệ thống đang dùng OTP dự phòng cho môi trường phát triển.'
    };
}

async function dispatchResetOtp(email, otp) {
    const delivery = await sendMail({
        to: email,
        subject: 'Mã đặt lại mật khẩu GEAR ZONE',
        html: `
            <div style="font-family: Arial, sans-serif; padding: 20px; color: #18181b;">
                <h2>Mã đặt lại mật khẩu: <span style="color: #f97316;">${otp}</span></h2>
                <p>Mã có hiệu lực trong 5 phút.</p>
            </div>
        `,
        devLabel: `DEV RESET OTP ${email}: ${otp}`
    });

    return {
        ...delivery,
        devOtp: delivery.otpDelivery === 'dev' ? otp : undefined,
        message: delivery.otpDelivery === 'email'
            ? 'Mã OTP đã được gửi về email của bạn.'
            : 'Mail chưa cấu hình, hệ thống đang dùng OTP dự phòng cho môi trường phát triển.'
    };
}

module.exports = {
    dispatchLoginOtp,
    dispatchResetOtp,
    getMailConfigError
};
