const sql = require('mssql');

const config = {
    user: process.env.DB_USER || 'sa',
    password: process.env.DB_PASSWORD || '123456',
    server: process.env.DB_SERVER || 'localhost',
    database: process.env.DB_DATABASE || 'SecureShopDB',
    options: {
        encrypt: false,
        trustServerCertificate: true,
        useUTC: false
    }
};

async function connectDb() {
    return sql.connect(config);
}

module.exports = {
    sql,
    config,
    connectDb
};
