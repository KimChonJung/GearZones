const express = require('express');
const { connectDb, sql } = require('../config/db');

const router = express.Router();

router.get('/products/category/:id', async (req, res) => {
    try {
        const categoryId = Number(req.params.id);
        const pool = await connectDb();
        const result = await pool.request()
            .input('cid', sql.Int, categoryId)
            .query('SELECT * FROM Products WHERE CategoryID = @cid');

        res.json(result.recordset);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;
