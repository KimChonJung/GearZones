const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { connectDb, sql } = require('../config/db');
const { dispatchLoginOtp, dispatchResetOtp } = require('./mailService');

const saltRounds = 10;
const otpCache = {};
const passwordResetCache = {};
const checkoutOtpCache = {};

function getRoleName(roleName) {
    return roleName === 'Admin' ? 'admin' : 'user';
}

function isUserActive(statusValue) {
    return statusValue === true || statusValue === 1 || statusValue === '1';
}

function buildClientUser(user) {
    return {
        name: user.FullName,
        email: user.Email,
        role: getRoleName(user.RoleName)
    };
}

async function getRoleIdByName(pool, roleName) {
    const result = await pool.request()
        .input('roleName', sql.NVarChar, roleName)
        .query(`
            SELECT TOP 1 RoleID
            FROM Roles
            WHERE RoleName = @roleName
            ORDER BY RoleID ASC
        `);

    return result.recordset[0]?.RoleID || null;
}

async function ensureLoginAuditTable() {
    const pool = await connectDb();
    await pool.request().query(`
        IF OBJECT_ID('dbo.LoginAuditLogs', 'U') IS NULL
        BEGIN
            CREATE TABLE dbo.LoginAuditLogs (
                LogID INT IDENTITY(1,1) PRIMARY KEY,
                Email NVARCHAR(255) NULL,
                FullName NVARCHAR(255) NULL,
                RoleName NVARCHAR(50) NULL,
                AttemptType NVARCHAR(30) NOT NULL,
                Success BIT NOT NULL DEFAULT 0,
                FailureReason NVARCHAR(255) NULL,
                IpAddress NVARCHAR(100) NULL,
                UserAgent NVARCHAR(500) NULL,
                CreatedAt DATETIME NOT NULL DEFAULT GETDATE()
            );
        END
    `);
}

function getRequestIp(req) {
    return (
        req.headers['x-forwarded-for'] ||
        req.socket?.remoteAddress ||
        req.ip ||
        ''
    ).toString().split(',')[0].trim();
}

async function recordLoginAudit(req, payload = {}) {
    try {
        await ensureLoginAuditTable();
        const pool = await connectDb();
        await pool.request()
            .input('email', sql.NVarChar, payload.email || null)
            .input('fullName', sql.NVarChar, payload.fullName || null)
            .input('roleName', sql.NVarChar, payload.roleName || null)
            .input('attemptType', sql.NVarChar, payload.attemptType || 'LOGIN')
            .input('success', sql.Bit, payload.success ? 1 : 0)
            .input('failureReason', sql.NVarChar, payload.failureReason || null)
            .input('ipAddress', sql.NVarChar, getRequestIp(req))
            .input('userAgent', sql.NVarChar, req.headers['user-agent'] || null)
            .query(`
                INSERT INTO LoginAuditLogs (
                    Email,
                    FullName,
                    RoleName,
                    AttemptType,
                    Success,
                    FailureReason,
                    IpAddress,
                    UserAgent
                )
                VALUES (
                    @email,
                    @fullName,
                    @roleName,
                    @attemptType,
                    @success,
                    @failureReason,
                    @ipAddress,
                    @userAgent
                )
            `);
    } catch (error) {
        console.error('Login audit logging failed:', error.message);
    }
}

async function findUserByEmail(email) {
    const pool = await connectDb();
    const result = await pool.request()
        .input('email', sql.NVarChar, email)
        .query(`
            SELECT u.*, r.RoleName
            FROM Users u
            LEFT JOIN Roles r ON u.RoleID = r.RoleID
            WHERE u.Email = @email
        `);

    return result.recordset[0] || null;
}

async function registerUser({ fullName, email, password }) {
    const pool = await connectDb();
    const customerRoleId = await getRoleIdByName(pool, 'Customer');
    const existingUser = await pool.request()
        .input('email', sql.NVarChar, email)
        .query('SELECT Email FROM Users WHERE Email = @email');

    if (existingUser.recordset.length > 0) {
        throw new Error('Email này đã được sử dụng. Vui lòng chọn email khác.');
    }

    const hashedPassword = await bcrypt.hash(password, saltRounds);
    await pool.request()
        .input('name', sql.NVarChar, fullName)
        .input('email', sql.NVarChar, email)
        .input('pass', sql.NVarChar, hashedPassword)
        .input('roleId', sql.Int, customerRoleId)
        .query(`
            INSERT INTO Users (FullName, Email, PasswordHash, RoleID)
            VALUES (@name, @email, @pass, @roleId)
        `);
}

async function createLoginOtpFlow({ email, password, req, attemptType = 'LOGIN' }) {
    const user = await findUserByEmail(email);

    if (!user) {
        if (req) {
            await recordLoginAudit(req, {
                email,
                attemptType,
                success: false,
                failureReason: 'EMAIL_NOT_FOUND'
            });
        }
        throw new Error('Không tìm thấy tài khoản.');
    }

    if (!isUserActive(user.Status)) {
        if (req) {
            await recordLoginAudit(req, {
                email,
                fullName: user.FullName,
                roleName: user.RoleName,
                attemptType,
                success: false,
                failureReason: 'ACCOUNT_LOCKED'
            });
        }
        throw new Error('Tài khoản của bạn hiện đang bị khóa.');
    }

    const isPasswordMatch = await bcrypt.compare(password, user.PasswordHash);
    if (!isPasswordMatch) {
        if (req) {
            await recordLoginAudit(req, {
                email,
                fullName: user.FullName,
                roleName: user.RoleName,
                attemptType,
                success: false,
                failureReason: 'INVALID_PASSWORD'
            });
        }
        throw new Error('Mật khẩu không đúng.');
    }

    const otp = String(Math.floor(100000 + Math.random() * 900000));
    otpCache[email] = {
        otp,
        user,
        attemptType,
        expiresAt: Date.now() + 5 * 60 * 1000
    };

    return dispatchLoginOtp(email, otp);
}

async function verifyLoginOtp({ email, otp, req, attemptType = 'LOGIN' }) {
    const cached = otpCache[email];
    if (!cached || cached.attemptType !== attemptType) {
        throw new Error('Phiên xác thực không hợp lệ.');
    }

    if (Date.now() > cached.expiresAt) {
        delete otpCache[email];
        throw new Error('Mã OTP đã hết hạn.');
    }

    if (String(cached.otp) !== String(otp).trim()) {
        throw new Error('Mã OTP chưa chính xác.');
    }

    delete otpCache[email];

    if (req) {
        await recordLoginAudit(req, {
            email: cached.user.Email,
            fullName: cached.user.FullName,
            roleName: cached.user.RoleName,
            attemptType,
            success: true
        });
    }

    return {
        user: buildClientUser(cached.user)
    };
}

async function createPasswordResetOtp(email) {
    const user = await findUserByEmail(email);
    if (!user) {
        throw new Error('Không tìm thấy tài khoản.');
    }

    const otp = String(Math.floor(100000 + Math.random() * 900000));
    const token = crypto.randomBytes(16).toString('hex');
    passwordResetCache[email] = {
        otp,
        token,
        expiresAt: Date.now() + 5 * 60 * 1000
    };

    const delivery = await dispatchResetOtp(email, otp);
    return {
        ...delivery,
        resetToken: token
    };
}

async function resetPassword({ email, otp, newPassword }) {
    const cached = passwordResetCache[email];
    if (!cached) {
        throw new Error('Yêu cầu đặt lại mật khẩu không hợp lệ.');
    }

    if (Date.now() > cached.expiresAt) {
        delete passwordResetCache[email];
        throw new Error('Mã OTP đã hết hạn.');
    }

    if (String(cached.otp) !== String(otp).trim()) {
        throw new Error('Mã OTP chưa chính xác.');
    }

    const hashedPassword = await bcrypt.hash(newPassword, saltRounds);
    const pool = await connectDb();
    await pool.request()
        .input('email', sql.NVarChar, email)
        .input('password', sql.NVarChar, hashedPassword)
        .query(`
            UPDATE Users
            SET PasswordHash = @password
            WHERE Email = @email
        `);

    delete passwordResetCache[email];
}

module.exports = {
    buildClientUser,
    checkoutOtpCache,
    createLoginOtpFlow,
    createPasswordResetOtp,
    findUserByEmail,
    getRoleIdByName,
    isUserActive,
    recordLoginAudit,
    registerUser,
    resetPassword,
    verifyLoginOtp
};
