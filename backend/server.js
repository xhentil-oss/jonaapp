require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');

const authRoutes    = require('./routes/auth');
const courseRoutes  = require('./routes/courses');
const lessonRoutes  = require('./routes/lessons');
const userRoutes    = require('./routes/user');
const adminRoutes   = require('./routes/admin');
const paymentRoutes = require('./routes/payments');

const app = express();
app.set('trust proxy', 'loopback');

const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir);

// Origjinat e aplikacionit mobil (Capacitor): iOS = capacitor://localhost, Android = https://localhost
const capacitorOrigins = ['capacitor://localhost', 'https://localhost', 'http://localhost'];
// Aplikacioni web shërbehet nga ky server, ndaj origjina e vet lejohet gjithmonë.
const selfOrigin = process.env.PUBLIC_URL || 'https://app.jonacademy.com';
const allowedOrigins = [
  ...capacitorOrigins,
  selfOrigin,
  ...(process.env.ALLOWED_ORIGINS || '').split(',').map(o => o.trim()).filter(Boolean),
];

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) callback(null, true);
    else callback(new Error('Not allowed by CORS'));
  },
}));
// Webhook-u i Stripe kërkon body-n e papërpunuar për verifikimin e nënshkrimit
app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));
app.use(express.json());
app.use('/uploads', express.static(uploadsDir));

app.use('/api/auth',    authRoutes);
app.use('/api/courses', courseRoutes);
app.use('/api/lessons', lessonRoutes);
app.use('/api/user',    userRoutes);
app.use('/api/admin',   adminRoutes);
app.use('/api/payments', paymentRoutes);

app.get('/api/health', (req, res) => res.json({ status: 'ok', message: 'JonaAcademy API running' }));

// ── Aplikacioni web (build-i i jona-academy/dist i ngarkuar te public/) ──────
// Skedarët realë (assets, imazhe, privacy.html…) shërbehen direkt; çdo adresë tjetër
// e aplikacionit (/login, /home, /course/5…) merr index.html që React të bëjë routing-un.
const webDir = path.join(__dirname, 'public');
app.use(express.static(webDir, { index: 'index.html', maxAge: '1h', setHeaders: (res, file) => {
  if (file.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
} }));
app.get(/^\/(?!api\/|uploads\/).*/, (req, res, next) => {
  const indexFile = path.join(webDir, 'index.html');
  if (!fs.existsSync(indexFile)) return next();
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(indexFile);
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
