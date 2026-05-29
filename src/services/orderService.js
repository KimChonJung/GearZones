const { connectDb, sql } = require('../config/db');
const { paymentConfig } = require('../config/env');
const { isUserActive } = require('./authService');

async function ensureOrderEnhancements() {
    const pool = await connectDb();
    await pool.request().query(`
        IF COL_LENGTH('dbo.Orders', 'PaymentMethod') IS NULL
            ALTER TABLE dbo.Orders ADD PaymentMethod NVARCHAR(50) NULL;

        IF COL_LENGTH('dbo.Orders', 'PaymentStatus') IS NULL
            ALTER TABLE dbo.Orders ADD PaymentStatus NVARCHAR(100) NULL;

        IF COL_LENGTH('dbo.Orders', 'PaymentCode') IS NULL
            ALTER TABLE dbo.Orders ADD PaymentCode NVARCHAR(100) NULL;

        IF COL_LENGTH('dbo.Orders', 'CustomerNote') IS NULL
            ALTER TABLE dbo.Orders ADD CustomerNote NVARCHAR(500) NULL;

        IF EXISTS (
            SELECT 1
            FROM sys.columns
            WHERE object_id = OBJECT_ID('dbo.Orders')
              AND name = 'Status'
              AND max_length < 200
        )
            ALTER TABLE dbo.Orders ALTER COLUMN Status NVARCHAR(100) NULL;

        IF EXISTS (
            SELECT 1
            FROM sys.columns
            WHERE object_id = OBJECT_ID('dbo.Orders')
              AND name = 'PaymentStatus'
              AND max_length < 200
        )
            ALTER TABLE dbo.Orders ALTER COLUMN PaymentStatus NVARCHAR(100) NULL;

        UPDATE dbo.Orders
        SET PaymentMethod = ISNULL(PaymentMethod, N'COD'),
            PaymentStatus = ISNULL(PaymentStatus, N'Chua thanh toan'),
            PaymentCode = ISNULL(PaymentCode, CONCAT('ORD', OrderID))
        WHERE PaymentMethod IS NULL
           OR PaymentStatus IS NULL
           OR PaymentCode IS NULL;
    `);
}

function buildTransferQrData({ amount, paymentCode }) {
    const { bankBin, bankAccount, bankOwner, bankName, bankQrImage } = paymentConfig;

    if (!bankBin || !bankAccount) {
        return null;
    }

    const normalizedAmount = Math.max(0, Math.round(Number(amount) || 0));
    const addInfo = paymentCode || `ORD${Date.now()}`;
    const qrImageUrl = bankQrImage || `https://img.vietqr.io/image/${bankBin}-${bankAccount}-compact2.png?amount=${normalizedAmount}&addInfo=${encodeURIComponent(addInfo)}&accountName=${encodeURIComponent(bankOwner)}`;

    return {
        bankName: bankName || 'Sacombank',
        bankOwner,
        bankAccount,
        bankBin,
        amount: normalizedAmount,
        addInfo,
        qrImageUrl
    };
}

async function createEnhancedOrder(payload = {}) {
    const { email, shippingAddress, paymentMethod, customerNote, details } = payload;

    if (!email) {
        throw new Error('Vui lòng đăng nhập để tiếp tục thanh toán.');
    }

    if (!shippingAddress || !shippingAddress.trim()) {
        throw new Error('Vui lòng nhập địa chỉ nhận hàng.');
    }

    if (!Array.isArray(details) || details.length === 0) {
        throw new Error('Giỏ hàng của bạn đang trống.');
    }

    const normalizedPaymentMethod = String(paymentMethod || 'COD').toUpperCase() === 'BANK' ? 'BANK' : 'COD';
    const orderStatus = normalizedPaymentMethod === 'BANK' ? 'Cho xac nhan thanh toan' : 'Cho xac nhan';
    const paymentStatus = normalizedPaymentMethod === 'BANK' ? 'Cho xac nhan chuyen khoan' : 'Chua thanh toan';
    const paymentCode = `ORD${Date.now()}`;

    await ensureOrderEnhancements();

    const pool = await connectDb();
    const transaction = new sql.Transaction(pool);

    try {
        await transaction.begin();

        const userResult = await new sql.Request(transaction)
            .input('email', sql.NVarChar, email)
            .query('SELECT UserID, Status FROM Users WHERE Email = @email');

        if (userResult.recordset.length === 0) {
            throw new Error('Không tìm thấy tài khoản thanh toán hợp lệ.');
        }

        const account = userResult.recordset[0];
        if (!isUserActive(account.Status)) {
            throw new Error('Tài khoản của bạn hiện đang bị khóa.');
        }

        const detailRows = [];
        let calculatedTotal = 0;

        for (const item of details) {
            const productId = Number(item.productID || item.ProductID);
            const quantity = Number(item.quantity || 0);

            if (!productId || quantity <= 0) {
                throw new Error('Dữ liệu sản phẩm trong giỏ hàng không hợp lệ.');
            }

            const productResult = await new sql.Request(transaction)
                .input('productId', sql.Int, productId)
                .query(`
                    SELECT ProductID, ProductName, Price, Stock
                    FROM Products
                    WHERE ProductID = @productId
                `);

            if (productResult.recordset.length === 0) {
                throw new Error(`Không tìm thấy sản phẩm #${productId}.`);
            }

            const product = productResult.recordset[0];
            if (Number(product.Stock || 0) < quantity) {
                throw new Error(`Sản phẩm "${product.ProductName}" chỉ còn ${product.Stock || 0} trong kho.`);
            }

            detailRows.push({
                productId,
                quantity,
                unitPrice: Number(product.Price || 0)
            });

            calculatedTotal += Number(product.Price || 0) * quantity;
        }

        const orderResult = await new sql.Request(transaction)
            .input('userId', sql.Int, account.UserID)
            .input('total', sql.Decimal(18, 2), calculatedTotal)
            .input('status', sql.NVarChar, orderStatus)
            .input('address', sql.NVarChar, shippingAddress.trim())
            .input('paymentMethod', sql.NVarChar, normalizedPaymentMethod)
            .input('paymentStatus', sql.NVarChar, paymentStatus)
            .input('paymentCode', sql.NVarChar, paymentCode)
            .input('customerNote', sql.NVarChar, (customerNote || '').trim())
            .query(`
                INSERT INTO Orders (
                    UserID,
                    TotalAmount,
                    Status,
                    ShippingAddress,
                    PaymentMethod,
                    PaymentStatus,
                    PaymentCode,
                    CustomerNote
                )
                OUTPUT INSERTED.OrderID
                VALUES (
                    @userId,
                    @total,
                    @status,
                    @address,
                    @paymentMethod,
                    @paymentStatus,
                    @paymentCode,
                    @customerNote
                )
            `);

        const orderId = orderResult.recordset[0].OrderID;

        for (const item of detailRows) {
            await new sql.Request(transaction)
                .input('orderId', sql.Int, orderId)
                .input('productId', sql.Int, item.productId)
                .input('qty', sql.Int, item.quantity)
                .input('price', sql.Decimal(18, 2), item.unitPrice)
                .query(`
                    INSERT INTO OrderDetails (OrderID, ProductID, Quantity, UnitPrice)
                    VALUES (@orderId, @productId, @qty, @price)
                `);

            await new sql.Request(transaction)
                .input('productId', sql.Int, item.productId)
                .input('qty', sql.Int, item.quantity)
                .query(`
                    UPDATE Products
                    SET Stock = Stock - @qty
                    WHERE ProductID = @productId
                `);
        }

        await transaction.commit();

        return {
            success: true,
            orderId,
            paymentMethod: normalizedPaymentMethod,
            orderStatus,
            paymentStatus,
            paymentCode,
            qrData: normalizedPaymentMethod === 'BANK'
                ? buildTransferQrData({ amount: calculatedTotal, paymentCode })
                : null
        };
    } catch (error) {
        if (transaction && !transaction._aborted) {
            try {
                await transaction.rollback();
            } catch (rollbackError) {
                console.error('Rollback enhanced checkout failed:', rollbackError.message);
            }
        }

        throw error;
    }
}

module.exports = {
    createEnhancedOrder,
    ensureOrderEnhancements
};
