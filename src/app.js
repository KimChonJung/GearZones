require('dotenv').config();

const express = require('express');
const authRoutes = require('./routes/authRoutes');
const checkoutRoutes = require('./routes/checkoutRoutes');
const productRoutes = require('./routes/productRoutes');
const profileRoutes = require('./routes/profileRoutes');
const adminRoutes = require('./routes/adminRoutes');
const chatRoutes = require('./routes/chatRoutes');

const app = express();

app.use(express.static('public'));
app.use(express.json());

app.use(checkoutRoutes);
app.use(productRoutes);
app.use(authRoutes);
app.use(profileRoutes);
app.use(adminRoutes);
app.use(chatRoutes);

module.exports = app;
