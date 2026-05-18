const express = require('express');
const fs = require('fs');
const path = require('path');
const session = require('express-session');

const app = express();
const PORT = 3000;
const VIDEOS_DIR = path.join(__dirname, 'videos');
const USERS_FILE = path.join(__dirname, 'data', 'users.json');

const os = require('os');

// to get the IP of machine
function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    // Skip VirtualBox, VMware, and loopback adapters
    if (name.toLowerCase().includes('virtualbox') ||
        name.toLowerCase().includes('vmware') ||
        name.toLowerCase().includes('loopback')) continue;

    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

app.use(express.json());
app.use(express.static('public'));
app.use(session({
  secret: 'video-secret-key',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 } // 1 day
}));

// ── Helper: read/write users.json ──────────────────────────────
function readUsers() {
  try {
    if (!fs.existsSync(USERS_FILE)) return {};
    const content = fs.readFileSync(USERS_FILE, 'utf-8').trim();
    if (!content) return {};
    return JSON.parse(content);
  } catch (e) {
    return {};
  }
}
function writeUsers(data) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(data, null, 2));
}

// ── AUTH: Login ────────────────────────────────────────────────
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  const users = readUsers();
  if (!users[username]) {
    // Auto-register new user
    users[username] = { password, cache: [] };
    writeUsers(users);
  }
  if (users[username].password !== password) {
    return res.status(401).json({ error: 'Wrong password' });
  }
  req.session.user = username;
  res.json({ success: true, username });
});

// ── AUTH: Logout ───────────────────────────────────────────────
app.post('/api/logout', (req, res) => {
  req.session.destroy();
  res.json({ success: true });
});

// ── AUTH: Who am I? ────────────────────────────────────────────
app.get('/api/me', (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: 'Not logged in' });
  res.json({ username: req.session.user });
});

// ── VIDEOS: List all videos ────────────────────────────────────
app.get('/api/videos', (req, res) => {
  const files = fs.readdirSync(VIDEOS_DIR).filter(f => f.endsWith('.mp4'));
  res.json(files);
});

// ── VIDEOS: Stream with byte-range support ─────────────────────
app.get('/video/:filename', (req, res) => {
  const filePath = path.join(VIDEOS_DIR, req.params.filename);
  if (!fs.existsSync(filePath)) return res.status(404).send('Not found');

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const [startStr, endStr] = range.replace(/bytes=/, '').split('-');
    const start = parseInt(startStr, 10);
    const end = endStr ? parseInt(endStr, 10) : fileSize - 1;
    const chunkSize = end - start + 1;

    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': 'video/mp4',
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': 'video/mp4',
    });
    fs.createReadStream(filePath).pipe(res);
  }
});

// ── CACHE: Get user's recently watched ────────────────────────
app.get('/api/cache', (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: 'Not logged in' });
  const users = readUsers();
  res.json(users[req.session.user].cache || []);
});

// ── CACHE: Update when user watches a video ───────────────────
app.post('/api/cache', (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: 'Not logged in' });
  const { video } = req.body;
  const users = readUsers();
  let cache = users[req.session.user].cache || [];

  // Remove duplicate, add to front, keep last 10
  cache = cache.filter(v => v !== video);
  cache.unshift(video);
  cache = cache.slice(0, 10);

  users[req.session.user].cache = cache;
  writeUsers(users);
  res.json({ success: true });
});

app.listen(PORT, '0.0.0.0', () => {
    const ip = getLocalIP();
    console.log(`Server running at http://localhost:${PORT}`);
    console.log(`Others on network: http://${ip}:${PORT}`);
});