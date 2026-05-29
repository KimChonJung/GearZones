const bcrypt = require('bcrypt');
const express = require('express');
const { connectDb, sql } = require('../config/db');

const router = express.Router();

router.get('/api/profile', async (req, res) => {
    try {
        const email = String(req.query.email || '').trim();
        if (!email) {
            return res.status(400).json({ success: false, message: 'Thiếu email để lấy hồ sơ.' });
        }

        const pool = await connectDb();
        const result = await pool.request()
            .input('email', sql.NVarChar, email)
            .query(`
                SELECT TOP 1 UserID, FullName, Email, Status, RoleID
                FROM Users
                WHERE Email = @email
            `);

        if (!result.recordset.length) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
        }

        res.json({ success: true, profile: result.recordset[0] });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.patch('/api/profile', async (req, res) => {
    try {
        const { email, fullName } = req.body;
        if (!email || !fullName) {
            return res.status(400).json({ success: false, message: 'Thiếu thông tin cập nhật hồ sơ.' });
        }

        const pool = await connectDb();
        await pool.request()
            .input('email', sql.NVarChar, email)
            .input('fullName', sql.NVarChar, fullName)
            .query(`
                UPDATE Users
                SET FullName = @fullName
                WHERE Email = @email
            `);

        res.json({ success: true, message: 'Cập nhật hồ sơ thành công.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.patch('/api/profile/change-password', async (req, res) => {
    try {
        const { email, currentPassword, newPassword } = req.body;
        if (!email || !currentPassword || !newPassword) {
            return res.status(400).json({ success: false, message: 'Thiếu thông tin đổi mật khẩu.' });
        }

        const pool = await connectDb();
        const result = await pool.request()
            .input('email', sql.NVarChar, email)
            .query('SELECT TOP 1 PasswordHash FROM Users WHERE Email = @email');

        if (!result.recordset.length) {
            return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
        }

        const isMatch = await bcrypt.compare(currentPassword, result.recordset[0].PasswordHash);
        if (!isMatch) {
            return res.status(400).json({ success: false, message: 'Mật khẩu hiện tại không đúng.' });
        }

        const nextHash = await bcrypt.hash(newPassword, 10);
        await pool.request()
            .input('email', sql.NVarChar, email)
            .input('password', sql.NVarChar, nextHash)
            .query('UPDATE Users SET PasswordHash = @password WHERE Email = @email');

        res.json({ success: true, message: 'Đổi mật khẩu thành công.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.get('/api/profile/orders', async (req, res) => {
    try {
        const email = String(req.query.email || '').trim();
        if (!email) {
            return res.status(400).json({ success: false, message: 'Thiếu email để lấy đơn hàng.' });
        }

        const pool = await connectDb();
        const result = await pool.request()
            .input('email', sql.NVarChar, email)
            .query(`
                SELECT o.OrderID, o.TotalAmount, o.Status, o.ShippingAddress, o.PaymentMethod, o.PaymentStatus, o.PaymentCode, o.CustomerNote, o.OrderDate
                FROM Orders o
                JOIN Users u ON o.UserID = u.UserID
                WHERE u.Email = @email
                ORDER BY o.OrderID DESC
            `);

        res.json({ success: true, orders: result.recordset });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.patch('/api/profile/orders/:id/mark-paid', async (req, res) => {
    try {
        const orderId = Number(req.params.id);
        const pool = await connectDb();
        await pool.request()
            .input('orderId', sql.Int, orderId)
            .query(`
                UPDATE Orders
                SET PaymentStatus = N'Da thanh toan',
                    Status = CASE WHEN Status = N'Cho xac nhan thanh toan' THEN N'Cho xac nhan' ELSE Status END
                WHERE OrderID = @orderId
            `);

        res.json({ success: true, message: 'Đã cập nhật trạng thái thanh toán.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;
