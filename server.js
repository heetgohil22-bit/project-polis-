const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const jwt = require('jsonwebtoken');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Admin Credentials & JWT Secret (override via environment variables in production)
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'heetg34';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'pass123';
const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_polis_key_998877';

// Spatial reference: SVG (400, 250) maps to Central Dispatch HQ (19.1050, 72.8500)
const MAP_W = 800;
const MAP_H = 500;
const HQ_X = MAP_W / 2;
const HQ_Y = MAP_H / 2;
const HQ_LAT = 19.1050;
const HQ_LNG = 72.8500;
const DEG_PER_PX = 0.0001;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Coordinate helpers keeping SVG (x, y) and geographic (lat, lng) synchronized
function svgToGeo(x, y) {
  return {
    lat: Number((HQ_LAT + (HQ_Y - y) * DEG_PER_PX).toFixed(5)),
    lng: Number((HQ_LNG + (x - HQ_X) * DEG_PER_PX).toFixed(5))
  };
}

function geoToSvg(lat, lng) {
  const rawX = HQ_X + (lng - HQ_LNG) / DEG_PER_PX;
  const rawY = HQ_Y - (lat - HQ_LAT) / DEG_PER_PX;
  return {
    x: Math.round(Math.max(20, Math.min(MAP_W - 20, rawX))),
    y: Math.round(Math.max(20, Math.min(MAP_H - 20, rawY)))
  };
}

function isValidNum(val) {
  return val !== null && val !== undefined && val !== '' && Number.isFinite(Number(val));
}

function resolveCoordinates(inputX, inputY, inputLat, inputLng) {
  const hasSvg = isValidNum(inputX) && isValidNum(inputY);
  const hasGeo = isValidNum(inputLat) && isValidNum(inputLng);

  if (hasSvg && hasGeo) {
    return {
      x: Math.round(Number(inputX)),
      y: Math.round(Number(inputY)),
      lat: Number(inputLat),
      lng: Number(inputLng)
    };
  }
  if (hasGeo) {
    const lat = Number(inputLat);
    const lng = Number(inputLng);
    return { ...geoToSvg(lat, lng), lat, lng };
  }
  if (hasSvg) {
    const x = Math.round(Number(inputX));
    const y = Math.round(Number(inputY));
    return { x, y, ...svgToGeo(x, y) };
  }
  const x = Math.round(60 + Math.random() * 680);
  const y = Math.round(40 + Math.random() * 420);
  return { x, y, ...svgToGeo(x, y) };
}

function normalizeStatus(status) {
  const map = {
    new: 'new',
    pending: 'new',
    inprogress: 'inprogress',
    'in progress': 'inprogress',
    resolved: 'resolved'
  };
  if (!status) return null;
  return map[String(status).trim().toLowerCase()] || null;
}

function parseRow(row) {
  if (!row) return null;
  let resources = [];
  try {
    resources = row.resources ? JSON.parse(row.resources) : [];
    if (!Array.isArray(resources)) resources = [];
  } catch {
    resources = [];
  }
  return { ...row, resources };
}

// Initialize SQLite Database
const db = new sqlite3.Database(path.join(__dirname, 'polis.db'), (err) => {
  if (err) console.error('Database error:', err.message);
  else console.log('Connected to SQLite database (polis.db).');
});

// Create Tables & Seed Initial Data
db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS complaints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      location_name TEXT NOT NULL,
      category TEXT DEFAULT 'infrastructure',
      x REAL NOT NULL,
      y REAL NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      symbol TEXT DEFAULT '🚨',
      status TEXT DEFAULT 'new',
      upvotes INTEGER DEFAULT 0,
      resources TEXT DEFAULT '[]',
      raised_at TEXT NOT NULL,
      eta TEXT DEFAULT 'Awaiting Dispatch',
      resolved_at TEXT DEFAULT NULL
    )
  `);

  db.get('SELECT COUNT(*) AS count FROM complaints', (err, row) => {
    if (err) {
      console.error('Seed check failed:', err.message);
      return;
    }
    if (row && row.count === 0) {
      const now = Date.now();
      const minsAgo = (m) => new Date(now - m * 60000).toISOString();
      const minsAhead = (m) => new Date(now + m * 60000).toISOString();

      const seeds = [
        {
          title: 'Main Water Pipeline Burst - Sector 4',
          description: 'Major pipeline pressure drop & surface flooding near North Avenue junction.',
          location_name: 'North Avenue Jct • Mumbai HQ',
          category: 'sanitation',
          lat: 19.1200, lng: 72.8330,
          symbol: '💧',
          status: 'inprogress',
          upvotes: 47,
          resources: ['https://example.com/report/12'],
          raised_at: minsAgo(23),
          eta: minsAhead(14),
          resolved_at: null
        },
        {
          title: 'Transformer Sparking & Outage',
          description: 'Substation feeder sparking; streetlights and residential block offline.',
          location_name: 'West Market Crossroad • Mumbai',
          category: 'safety',
          lat: 19.0940, lng: 72.8380,
          symbol: '⚡',
          status: 'new',
          upvotes: 31,
          resources: [],
          raised_at: minsAgo(18),
          eta: 'Awaiting Dispatch',
          resolved_at: null
        },
        {
          title: 'Fallen Tree Cleared',
          description: 'Banyan branch cleared from commuter corridor after windstorm.',
          location_name: 'Powai JVLR • Mumbai',
          category: 'greenery',
          lat: 19.0950, lng: 72.8660,
          symbol: '✅',
          status: 'resolved',
          upvotes: 19,
          resources: [],
          raised_at: minsAgo(90),
          eta: 'Complete',
          resolved_at: minsAgo(53)
        },
        {
          title: 'Thames Embankment Signal Fault',
          description: 'Traffic light controller desynchronized at Victoria Embankment.',
          location_name: 'Westminster, London, UK',
          category: 'infrastructure',
          lat: 51.5074, lng: -0.1278,
          symbol: '🚧',
          status: 'inprogress',
          upvotes: 28,
          resources: [],
          raised_at: minsAgo(32),
          eta: minsAhead(18),
          resolved_at: null
        },
        {
          title: 'Midtown Water Main Inspection',
          description: 'Subsurface sensor flagged anomalous pressure near 5th Ave.',
          location_name: 'Manhattan, New York, USA',
          category: 'sanitation',
          lat: 40.7549, lng: -73.9840,
          symbol: '🚨',
          status: 'new',
          upvotes: 36,
          resources: [],
          raised_at: minsAgo(40),
          eta: 'Awaiting Dispatch',
          resolved_at: null
        },
        {
          title: 'Shibuya Grid Load Balancing',
          description: 'Auxiliary power relay stabilized after peak demand alert.',
          location_name: 'Shibuya, Tokyo, Japan',
          category: 'safety',
          lat: 35.6595, lng: 139.7004,
          symbol: '⚡',
          status: 'resolved',
          upvotes: 22,
          resources: [],
          raised_at: minsAgo(110),
          eta: 'Complete',
          resolved_at: minsAgo(82)
        },
        {
          title: 'Sheikh Zayed Rd Lane Closure',
          description: 'Emergency barrier repair and debris sweep in progress.',
          location_name: 'Downtown Dubai, UAE',
          category: 'infrastructure',
          lat: 25.1972, lng: 55.2744,
          symbol: '🚧',
          status: 'inprogress',
          upvotes: 15,
          resources: [],
          raised_at: minsAgo(25),
          eta: minsAhead(11),
          resolved_at: null
        },
        {
          title: 'Harbour Bridge Drainage Alert',
          description: 'Storm drain grate cleared ahead of coastal squall.',
          location_name: 'Sydney CBD, Australia',
          category: 'greenery',
          lat: -33.8568, lng: 151.2153,
          symbol: '🌳',
          status: 'resolved',
          upvotes: 14,
          resources: [],
          raised_at: minsAgo(140),
          eta: 'Complete',
          resolved_at: minsAgo(115)
        }
      ];

      const stmt = db.prepare(`
        INSERT INTO complaints
          (title, description, location_name, category, x, y, lat, lng, symbol, status, upvotes, resources, raised_at, eta, resolved_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      seeds.forEach((s) => {
        const svg = geoToSvg(s.lat, s.lng);
        stmt.run(
          s.title,
          s.description,
          s.location_name,
          s.category,
          svg.x,
          svg.y,
          s.lat,
          s.lng,
          s.symbol,
          s.status,
          s.upvotes,
          JSON.stringify(s.resources),
          s.raised_at,
          s.eta,
          s.resolved_at
        );
      });
      stmt.finalize();
    }
  });
});

// Middleware: Verify Admin JWT Token
function verifyAdmin(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access denied. Admin login required.' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired admin token.' });
    req.user = user;
    next();
  });
}

// --- API ROUTES ---

// 1. Admin Login
app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body || {};
  if (username === ADMIN_USERNAME && password === ADMIN_PASSWORD) {
    const token = jwt.sign({ role: 'admin', username }, JWT_SECRET, { expiresIn: '6h' });
    return res.json({ token, username, message: 'Admin authenticated successfully.' });
  }
  return res.status(401).json({ error: 'The provided username or password is wrong.' });
});

// 2. Admin Token Verification
app.get('/api/admin/verify', verifyAdmin, (req, res) => {
  res.json({ valid: true, user: req.user });
});

// 3. Public: Get All Complaints
app.get('/api/complaints', (req, res) => {
  db.all('SELECT * FROM complaints ORDER BY id DESC', [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows.map(parseRow));
  });
});

// 4. Public: Raise a New Complaint
app.post('/api/complaints', (req, res) => {
  const { title, description, location_name, category, x, y, lat, lng, symbol, resources } = req.body || {};
  if (!title || !String(title).trim()) {
    return res.status(400).json({ error: 'Title is required.' });
  }

  const coords = resolveCoordinates(x, y, lat, lng);
  const safeLocation = (location_name && String(location_name).trim()) || 'Civic Zone';
  const safeCategory = ['infrastructure', 'sanitation', 'safety', 'greenery'].includes(category)
    ? category
    : 'infrastructure';
  const safeSymbol = symbol || '🚨';
  const safeResources = Array.isArray(resources) ? JSON.stringify(resources) : '[]';
  const raisedAt = new Date().toISOString();

  db.run(
    `INSERT INTO complaints
      (title, description, location_name, category, x, y, lat, lng, symbol, status, upvotes, resources, raised_at, eta)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', 0, ?, ?, 'Awaiting Dispatch')`,
    [
      String(title).trim(),
      String(description || '').trim(),
      safeLocation,
      safeCategory,
      coords.x,
      coords.y,
      coords.lat,
      coords.lng,
      safeSymbol,
      safeResources,
      raisedAt
    ],
    function (err) {
      if (err) return res.status(500).json({ error: err.message });
      db.get('SELECT * FROM complaints WHERE id = ?', [this.lastID], (getErr, row) => {
        if (getErr) return res.status(500).json({ error: getErr.message });
        res.status(201).json(parseRow(row));
      });
    }
  );
});

// 5. Public: Upvote Complaint
app.post('/api/complaints/:id/upvote', (req, res) => {
  const { id } = req.params;
  db.run('UPDATE complaints SET upvotes = upvotes + 1 WHERE id = ?', [id], function (err) {
    if (err) return res.status(500).json({ error: err.message });
    if (this.changes === 0) return res.status(404).json({ error: 'Complaint not found.' });
    db.get('SELECT * FROM complaints WHERE id = ?', [id], (getErr, row) => {
      if (getErr) return res.status(500).json({ error: getErr.message });
      res.json(parseRow(row));
    });
  });
});

// 6. ADMIN ONLY: Update Complaint (Status, Symbol, ETA, Category, Resources, Details, Resolved Time)
app.put('/api/complaints/:id', verifyAdmin, (req, res) => {
  const { id } = req.params;
  const body = req.body || {};

  db.get('SELECT * FROM complaints WHERE id = ?', [id], (err, existing) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!existing) return res.status(404).json({ error: 'Complaint not found.' });

    const nextStatus = normalizeStatus(body.status) || existing.status;

    let resolvedAt = existing.resolved_at;
    let nextEta = body.eta !== undefined ? body.eta : existing.eta;
    if (nextStatus === 'resolved' && existing.status !== 'resolved') {
      resolvedAt = new Date().toISOString();
      if (body.eta === undefined) nextEta = 'Completed';
    } else if (nextStatus !== 'resolved') {
      resolvedAt = null;
    }

    const nextCategory = ['infrastructure', 'sanitation', 'safety', 'greenery'].includes(body.category)
      ? body.category
      : existing.category;

    const hasGeoUpdate = body.lat !== undefined || body.lng !== undefined;
    const hasSvgUpdate = body.x !== undefined || body.y !== undefined;
    const coords = (hasGeoUpdate || hasSvgUpdate)
      ? resolveCoordinates(
          hasSvgUpdate ? body.x : (hasGeoUpdate ? null : existing.x),
          hasSvgUpdate ? body.y : (hasGeoUpdate ? null : existing.y),
          hasGeoUpdate ? (body.lat !== undefined ? body.lat : existing.lat) : (hasSvgUpdate ? null : existing.lat),
          hasGeoUpdate ? (body.lng !== undefined ? body.lng : existing.lng) : (hasSvgUpdate ? null : existing.lng)
        )
      : { x: existing.x, y: existing.y, lat: existing.lat, lng: existing.lng };

    const nextResources = Array.isArray(body.resources)
      ? JSON.stringify(body.resources)
      : existing.resources;

    db.run(
      `UPDATE complaints
       SET title = ?, description = ?, location_name = ?, category = ?,
           x = ?, y = ?, lat = ?, lng = ?,
           symbol = ?, status = ?, resources = ?, eta = ?, resolved_at = ?
       WHERE id = ?`,
      [
        body.title !== undefined ? String(body.title).trim() || existing.title : existing.title,
        body.description !== undefined ? String(body.description).trim() : existing.description,
        body.location_name !== undefined ? String(body.location_name).trim() || existing.location_name : existing.location_name,
        nextCategory,
        coords.x,
        coords.y,
        coords.lat,
        coords.lng,
        body.symbol !== undefined ? body.symbol : existing.symbol,
        nextStatus,
        nextResources,
        nextEta,
        resolvedAt,
        id
      ],
      function (updateErr) {
        if (updateErr) return res.status(500).json({ error: updateErr.message });
        db.get('SELECT * FROM complaints WHERE id = ?', [id], (getErr, row) => {
          if (getErr) return res.status(500).json({ error: getErr.message });
          res.json(parseRow(row));
        });
      }
    );
  });
});

// 7. ADMIN ONLY: Delete Complaint
app.delete('/api/complaints/:id', verifyAdmin, (req, res) => {
  db.run('DELETE FROM complaints WHERE id = ?', [req.params.id], function (err) {
    if (err) return res.status(500).json({ error: err.message });
    if (this.changes === 0) return res.status(404).json({ error: 'Complaint not found.' });
    res.json({ message: 'Complaint deleted.' });
  });
});

app.listen(PORT, () => {
  console.log(`Project Polis Full-Stack Server running at http://localhost:${PORT}`);
});
