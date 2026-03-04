const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = 3000;

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, '../frontend')));

// Initialize SQLite Database
const db = new sqlite3.Database('./stock.db', (err) => {
    if (err) console.error(err.message);
    console.log('Connected to SQLite database.');
});

// Create Tables
db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        sku TEXT UNIQUE NOT NULL,
        description TEXT,
        initialStock INTEGER DEFAULT 0,
        currentStock INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id INTEGER,
        type TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        notes TEXT,
        transaction_hash TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (product_id) REFERENCES products(id)
    )`);
});

// API Routes

// Get all products
app.get('/api/products', (req, res) => {
    db.all("SELECT * FROM products ORDER BY created_at DESC", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true, data: rows });
    });
});

// Add new product
app.post('/api/products', (req, res) => {
    const { name, sku, description, initialStock } = req.body;
    const stmt = db.prepare("INSERT INTO products (name, sku, description, initialStock, currentStock) VALUES (?, ?, ?, ?, ?)");
    stmt.run(name, sku, description, initialStock || 0, initialStock || 0, function(err) {
        if (err) return res.status(500).json({ success: false, error: err.message });
        res.json({ success: true, id: this.lastID });
    });
    stmt.finalize();
});

// Stock In (Add Stock)
app.post('/api/stockin', (req, res) => {
    const { productId, quantity, notes } = req.body;
    
    db.serialize(() => {
        // Update product stock
        db.run("UPDATE products SET currentStock = currentStock + ? WHERE id = ?", [quantity, productId], function(err) {
            if (err) return res.status(500).json({ success: false, error: err.message });
            
            // Add transaction record
            db.run("INSERT INTO transactions (product_id, type, quantity, notes) VALUES (?, 'STOCK_IN', ?, ?)", 
                [productId, quantity, notes || ''], function(err) {
                if (err) return res.status(500).json({ success: false, error: err.message });
                res.json({ success: true, message: 'Stock added successfully', transactionId: this.lastID });
            });
        });
    });
});

// Stock Out (Remove Stock)
app.post('/api/stockout', (req, res) => {
    const { productId, quantity, notes } = req.body;
    
    db.serialize(() => {
        // Check if enough stock
        db.get("SELECT currentStock FROM products WHERE id = ?", [productId], (err, row) => {
            if (err || !row) return res.status(500).json({ success: false, error: 'Product not found' });
            if (row.currentStock < quantity) return res.status(400).json({ success: false, error: 'Insufficient stock' });
            
            // Update product stock
            db.run("UPDATE products SET currentStock = currentStock - ? WHERE id = ?", [quantity, productId], function(err) {
                if (err) return res.status(500).json({ success: false, error: err.message });
                
                // Add transaction record
                db.run("INSERT INTO transactions (product_id, type, quantity, notes) VALUES (?, 'STOCK_OUT', ?, ?)", 
                    [productId, quantity, notes || ''], function(err) {
                    if (err) return res.status(500).json({ success: false, error: err.message });
                    res.json({ success: true, message: 'Stock removed successfully', transactionId: this.lastID });
                });
            });
        });
    });
});

// Get transaction history
app.get('/api/transactions', (req, res) => {
    const sql = `
        SELECT t.*, p.name as product_name, p.sku 
        FROM transactions t 
        JOIN products p ON t.product_id = p.id 
        ORDER BY t.created_at DESC 
        LIMIT 50
    `;
    db.all(sql, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true, data: rows });
    });
});

// Get dashboard stats
app.get('/api/stats', (req, res) => {
    db.get("SELECT COUNT(*) as totalProducts, SUM(currentStock) as totalStock FROM products", [], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        db.get("SELECT COUNT(*) as totalTransactions FROM transactions", [], (err2, row2) => {
            if (err2) return res.status(500).json({ error: err2.message });
            res.json({ 
                success: true, 
                data: { 
                    totalProducts: row.totalProducts || 0, 
                    totalStock: row.totalStock || 0,
                    totalTransactions: row2.totalTransactions || 0
                } 
            });
        });
    });
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});

