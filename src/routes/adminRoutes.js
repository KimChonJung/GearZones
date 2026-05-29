const express = require('express');
const { connectDb, sql } = require('../config/db');
const { ensureOrderEnhancements } = require('../services/orderService');

const router = express.Router();

router.get('/api/admin/summary', async (req, res) => {
    try {
        await ensureOrderEnhancements();
        const pool = await connectDb();
        const [userCount, productCount, orderCount, revenueResult] = await Promise.all([
            pool.request().query('SELECT COUNT(*) AS totalUsers FROM Users'),
            pool.request().query('SELECT COUNT(*) AS totalProducts FROM Products'),
            pool.request().query('SELECT COUNT(*) AS totalOrders FROM Orders'),
            pool.request().query(`
                SELECT ISNULL(SUM(TotalAmount), 0) AS totalRevenue
                FROM Orders
                WHERE PaymentStatus IN (N'Da thanh toan', N'Đã thanh toán')
                   OR PaymentMethod = 'COD'
            `)
        ]);

        res.json({
            success: true,
            summary: {
                totalUsers: userCount.recordset[0].totalUsers,
                totalProducts: productCount.recordset[0].totalProducts,
                totalOrders: orderCount.recordset[0].totalOrders,
                totalRevenue: revenueResult.recordset[0].totalRevenue
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.get('/api/admin/users', async (req, res) => {
    try {
        const pool = await connectDb();
        const result = await pool.request().query(`
            SELECT u.UserID, u.FullName, u.Email, u.Status, u.RoleID, r.RoleName
            FROM Users u
            LEFT JOIN Roles r ON u.RoleID = r.RoleID
            ORDER BY u.UserID DESC
        `);

        res.json({ success: true, users: result.recordset });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.get('/api/admin/login-audit', async (req, res) => {
    try {
        const pool = await connectDb();
        const result = await pool.request().query(`
            SELECT TOP 200
                LogID,
                Email,
                FullName,
                RoleName,
                AttemptType,
                Success,
                FailureReason,
                IpAddress,
                UserAgent,
                CreatedAt,
                CONVERT(VARCHAR(19), CreatedAt, 120) AS CreatedAtLocal
            FROM LoginAuditLogs
            ORDER BY LogID DESC
        `);
        res.json({ success: true, logs: result.recordset });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.delete('/api/admin/login-audit', async (req, res) => {
    try {
        const pool = await connectDb();
        await pool.request().query('DELETE FROM LoginAuditLogs');
        res.json({ success: true, message: 'Đã xóa toàn bộ lịch sử đăng nhập.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.patch('/api/admin/users/:id', async (req, res) => {
    try {
        const userId = Number(req.params.id);
        const { fullName, roleId, status } = req.body;
        const pool = await connectDb();
        const request = pool.request().input('userId', sql.Int, userId);
        const updates = [];

        if (fullName !== undefined) {
            request.input('fullName', sql.NVarChar, fullName);
            updates.push('FullName = @fullName');
        }
        if (roleId !== undefined) {
            request.input('roleId', sql.Int, Number(roleId));
            updates.push('RoleID = @roleId');
        }
        if (status !== undefined) {
            request.input('status', sql.Bit, status ? 1 : 0);
            updates.push('Status = @status');
        }

        if (!updates.length) {
            return res.status(400).json({ success: false, message: 'Không có dữ liệu cập nhật.' });
        }

        await request.query(`UPDATE Users SET ${updates.join(', ')} WHERE UserID = @userId`);
        res.json({ success: true, message: 'Cập nhật người dùng thành công.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.get('/api/admin/orders', async (req, res) => {
    try {
        await ensureOrderEnhancements();
        const pool = await connectDb();
        const result = await pool.request().query(`
            SELECT o.OrderID, o.TotalAmount, o.Status, o.ShippingAddress, o.PaymentMethod, o.PaymentStatus, o.PaymentCode, o.CustomerNote, o.OrderDate,
                   u.FullName, u.Email
            FROM Orders o
            JOIN Users u ON o.UserID = u.UserID
            ORDER BY o.OrderID DESC
        `);

        res.json({ success: true, orders: result.recordset });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.get('/api/admin/orders/:id/details', async (req, res) => {
    try {
        const orderId = Number(req.params.id);
        const pool = await connectDb();
        const result = await pool.request()
            .input('orderId', sql.Int, orderId)
            .query(`
                SELECT od.OrderID, od.ProductID, od.Quantity, od.UnitPrice, p.ProductName
                FROM OrderDetails od
                JOIN Products p ON od.ProductID = p.ProductID
                WHERE od.OrderID = @orderId
                ORDER BY od.ProductID ASC
            `);

        res.json({ success: true, details: result.recordset });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.patch('/api/admin/orders/:id/status', async (req, res) => {
    try {
        const orderId = Number(req.params.id);
        const { status, paymentStatus } = req.body;
        const pool = await connectDb();
        const request = pool.request().input('orderId', sql.Int, orderId);
        const updates = [];

        if (status !== undefined) {
            request.input('status', sql.NVarChar, status);
            updates.push('Status = @status');
        }
        if (paymentStatus !== undefined) {
            request.input('paymentStatus', sql.NVarChar, paymentStatus);
            updates.push('PaymentStatus = @paymentStatus');
        }
        if (!updates.length) {
            return res.status(400).json({ success: false, message: 'Không có trạng thái cần cập nhật.' });
        }

        await request.query(`UPDATE Orders SET ${updates.join(', ')} WHERE OrderID = @orderId`);
        res.json({ success: true, message: 'Cập nhật đơn hàng thành công.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.delete('/api/admin/orders', async (req, res) => {
    try {
        const pool = await connectDb();
        await pool.request().query(`
            DELETE FROM OrderDetails;
            DELETE FROM Orders;
        `);
        res.json({ success: true, message: 'Đã xóa toàn bộ lịch sử mua hàng.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.get('/api/admin/orders-legacy-disabled', (req, res) => {
    res.status(410).json({ success: false, message: 'API đơn hàng cũ đã bị vô hiệu hóa.' });
});

router.patch('/api/admin/orders/:id/status-legacy-disabled', (req, res) => {
    res.status(410).json({ success: false, message: 'API cập nhật trạng thái cũ đã bị vô hiệu hóa.' });
});

router.get('/api/admin/products', async (req, res) => {
    try {
        const pool = await connectDb();
        const result = await pool.request().query(`
            SELECT ProductID, ProductName, Description, Price, Stock, CategoryID, ImageURL
            FROM Products
            ORDER BY ProductID DESC
        `);

        res.json({ success: true, products: result.recordset });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.post('/api/admin/products', async (req, res) => {
    try {
        const { productName, description, price, stock, categoryId, imageURL } = req.body;
        const pool = await connectDb();
        await pool.request()
            .input('productName', sql.NVarChar, productName)
            .input('description', sql.NVarChar, description || '')
            .input('price', sql.Decimal(18, 2), Number(price || 0))
            .input('stock', sql.Int, Number(stock || 0))
            .input('categoryId', sql.Int, Number(categoryId || 0))
            .input('imageURL', sql.NVarChar, imageURL || '')
            .query(`
                INSERT INTO Products (ProductName, Description, Price, Stock, CategoryID, ImageURL)
                VALUES (@productName, @description, @price, @stock, @categoryId, @imageURL)
            `);

        res.json({ success: true, message: 'Tạo sản phẩm thành công.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.patch('/api/admin/products/:id', async (req, res) => {
    try {
        const productId = Number(req.params.id);
        const { productName, description, price, stock, categoryId, imageURL } = req.body;
        const pool = await connectDb();
        await pool.request()
            .input('productId', sql.Int, productId)
            .input('productName', sql.NVarChar, productName)
            .input('description', sql.NVarChar, description || '')
            .input('price', sql.Decimal(18, 2), Number(price || 0))
            .input('stock', sql.Int, Number(stock || 0))
            .input('categoryId', sql.Int, Number(categoryId || 0))
            .input('imageURL', sql.NVarChar, imageURL || '')
            .query(`
                UPDATE Products
                SET ProductName = @productName,
                    Description = @description,
                    Price = @price,
                    Stock = @stock,
                    CategoryID = @categoryId,
                    ImageURL = @imageURL
                WHERE ProductID = @productId
            `);

        res.json({ success: true, message: 'Cập nhật sản phẩm thành công.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.delete('/api/admin/products/:id', async (req, res) => {
    try {
        const productId = Number(req.params.id);
        const pool = await connectDb();
        await pool.request()
            .input('productId', sql.Int, productId)
            .query('DELETE FROM Products WHERE ProductID = @productId');

        res.json({ success: true, message: 'Xóa sản phẩm thành công.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.delete('/api/admin/products', async (req, res) => {
    try {
        const pool = await connectDb();
        await pool.request().query('DELETE FROM Products');
        res.json({ success: true, message: 'Đã xóa toàn bộ sản phẩm.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

router.delete('/api/admin/chat/conversations', async (req, res) => {
    try {
        const pool = await connectDb();
        await pool.request().query(`
            DELETE FROM ChatMessages;
            DELETE FROM ChatConversations;
        `);
        res.json({ success: true, message: 'Đã xóa toàn bộ hội thoại khách hàng.' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;
