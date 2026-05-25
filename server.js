const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// ✅ FIX 1: Serve frontend from SAME folder as server.js (your MTO folder)
app.use(express.static(path.join(__dirname)));

// Root route - serve index.html from same folder
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ✅ FIX 2: DB path is now relative — fleet.db will be created in the same MTO folder
const dbPath = path.join(__dirname, 'fleet.db');
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('❌ Database connection error:', err);
  } else {
    console.log('✅ Connected to SQLite database at:', dbPath);
    initializeDatabase();
  }
});

// Initialize database tables
function initializeDatabase() {
  db.serialize(() => {
    // Users table
    db.run(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        role TEXT DEFAULT 'user',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Vehicles table
    db.run(`
      CREATE TABLE IF NOT EXISTS vehicles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        registration TEXT UNIQUE NOT NULL,
        model TEXT NOT NULL,
        status TEXT DEFAULT 'available',
        mileage REAL DEFAULT 0,
        location TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Trips table
    db.run(`
      CREATE TABLE IF NOT EXISTS trips (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        vehicle_id INTEGER NOT NULL,
        driver_id INTEGER NOT NULL,
        start_location TEXT,
        end_location TEXT,
        start_time DATETIME,
        end_time DATETIME,
        distance REAL,
        status TEXT DEFAULT 'pending',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (vehicle_id) REFERENCES vehicles(id),
        FOREIGN KEY (driver_id) REFERENCES users(id)
      )
    `);

    // Maintenance table
    db.run(`
      CREATE TABLE IF NOT EXISTS maintenance (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        vehicle_id INTEGER NOT NULL,
        type TEXT,
        description TEXT,
        cost REAL,
        scheduled_date DATETIME,
        completed_date DATETIME,
        status TEXT DEFAULT 'pending',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (vehicle_id) REFERENCES vehicles(id)
      )
    `);

    // ✅ FIX 3: Seed the default admin user (KSPW / KSPW@123) if not already present
    db.run(
      `INSERT OR IGNORE INTO users (username, password, role) VALUES (?, ?, ?)`,
      ['KSPW', 'KSPW@123', 'admin'],
      (err) => {
        if (!err) console.log('✅ Default user KSPW ready (password: KSPW@123)');
      }
    );

    console.log('✅ Database tables initialized');
  });
}

// ============ AUTH ENDPOINTS ============
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }

  db.get(
    'SELECT * FROM users WHERE username = ? AND password = ?',
    [username, password],
    (err, row) => {
      if (err) return res.status(500).json({ error: 'Database error' });

      if (row) {
        res.json({
          success: true,
          user: { id: row.id, username: row.username, role: row.role }
        });
      } else {
        res.status(401).json({ error: 'Invalid credentials' });
      }
    }
  );
});

app.post('/api/register', (req, res) => {
  const { username, password, role } = req.body;

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password required' });
  }

  db.run(
    'INSERT INTO users (username, password, role) VALUES (?, ?, ?)',
    [username, password, role || 'user'],
    function(err) {
      if (err) {
        if (err.message.includes('UNIQUE')) {
          return res.status(409).json({ error: 'Username already exists' });
        }
        return res.status(500).json({ error: 'Database error' });
      }
      res.json({ success: true, userId: this.lastID, message: 'User registered successfully' });
    }
  );
});

// ============ VEHICLE ENDPOINTS ============
app.get('/api/vehicles', (req, res) => {
  db.all('SELECT * FROM vehicles', (err, rows) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    res.json(rows || []);
  });
});

app.post('/api/vehicles', (req, res) => {
  const { registration, model, status, mileage, location } = req.body;

  if (!registration || !model) {
    return res.status(400).json({ error: 'Registration and model required' });
  }

  db.run(
    'INSERT INTO vehicles (registration, model, status, mileage, location) VALUES (?, ?, ?, ?, ?)',
    [registration, model, status || 'available', mileage || 0, location],
    function(err) {
      if (err) return res.status(500).json({ error: 'Failed to add vehicle' });
      res.json({ success: true, vehicleId: this.lastID });
    }
  );
});

app.put('/api/vehicles/:id', (req, res) => {
  const { id } = req.params;
  const { status, mileage, location } = req.body;

  db.run(
    'UPDATE vehicles SET status = COALESCE(?, status), mileage = COALESCE(?, mileage), location = COALESCE(?, location), updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [status, mileage, location, id],
    function(err) {
      if (err) return res.status(500).json({ error: 'Update failed' });
      res.json({ success: true, message: 'Vehicle updated' });
    }
  );
});

// ============ TRIP ENDPOINTS ============
app.get('/api/trips', (req, res) => {
  db.all(`
    SELECT t.*, v.registration, u.username as driver_name 
    FROM trips t 
    LEFT JOIN vehicles v ON t.vehicle_id = v.id 
    LEFT JOIN users u ON t.driver_id = u.id
  `, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    res.json(rows || []);
  });
});

app.post('/api/trips', (req, res) => {
  const { vehicle_id, driver_id, start_location, end_location } = req.body;

  if (!vehicle_id || !driver_id) {
    return res.status(400).json({ error: 'Vehicle and driver required' });
  }

  db.run(
    'INSERT INTO trips (vehicle_id, driver_id, start_location, end_location, start_time, status) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, ?)',
    [vehicle_id, driver_id, start_location, end_location, 'ongoing'],
    function(err) {
      if (err) return res.status(500).json({ error: 'Failed to create trip' });
      res.json({ success: true, tripId: this.lastID });
    }
  );
});

app.put('/api/trips/:id/end', (req, res) => {
  const { id } = req.params;
  const { distance } = req.body;

  db.run(
    'UPDATE trips SET end_time = CURRENT_TIMESTAMP, distance = ?, status = ? WHERE id = ?',
    [distance, 'completed', id],
    function(err) {
      if (err) return res.status(500).json({ error: 'Update failed' });
      res.json({ success: true, message: 'Trip ended' });
    }
  );
});

// ============ MAINTENANCE ENDPOINTS ============
app.get('/api/maintenance', (req, res) => {
  db.all(`
    SELECT m.*, v.registration 
    FROM maintenance m 
    LEFT JOIN vehicles v ON m.vehicle_id = v.id
  `, (err, rows) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    res.json(rows || []);
  });
});

app.post('/api/maintenance', (req, res) => {
  const { vehicle_id, type, description, cost, scheduled_date } = req.body;

  if (!vehicle_id) {
    return res.status(400).json({ error: 'Vehicle ID required' });
  }

  db.run(
    'INSERT INTO maintenance (vehicle_id, type, description, cost, scheduled_date, status) VALUES (?, ?, ?, ?, ?, ?)',
    [vehicle_id, type, description, cost, scheduled_date, 'pending'],
    function(err) {
      if (err) return res.status(500).json({ error: 'Failed to create maintenance record' });
      res.json({ success: true, maintenanceId: this.lastID });
    }
  );
});

// ============ STATISTICS ENDPOINT ============
app.get('/api/stats', (req, res) => {
  db.get(`
    SELECT 
      (SELECT COUNT(*) FROM vehicles) as total_vehicles,
      (SELECT COUNT(*) FROM vehicles WHERE status = 'available') as available_vehicles,
      (SELECT COUNT(*) FROM trips WHERE status = 'ongoing') as active_trips,
      (SELECT COUNT(*) FROM maintenance WHERE status = 'pending') as pending_maintenance
  `, (err, row) => {
    if (err) return res.status(500).json({ error: 'Database error' });
    res.json(row || {});
  });
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: '✅ Server is running', timestamp: new Date() });
});

let server;

// Start server
function startServer() {
  if (server) return server;

  server = app.listen(PORT, () => {
  console.log(`\n🚀 Fleet Management Server running at http://localhost:${PORT}`);
  console.log(`📂 Database: ${dbPath}`);
  console.log(`🌐 Open your browser at: http://localhost:${PORT}\n`);
  });

  return server;
}

if (require.main === module) {
  startServer();
}

// Graceful shutdown
process.on('SIGINT', () => {
  db.close((err) => {
    if (err) console.error(err);
    console.log('\n🔴 Database connection closed. Server stopped.');
    process.exit(0);
  });
});

module.exports = { app, startServer, PORT };
