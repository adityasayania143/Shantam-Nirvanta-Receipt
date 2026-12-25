const express = require('express');
const cors = require('cors');
const fs = require('node:fs');
const path = require('node:path');
const { getDb, closeDb } = require('./db');
const { requireAuth, requireAdmin } = require('./utils/auth');
const { closeBrowser } = require('./services/pdfService');

const authRoutes = require('./routes/authRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const flatsRoutes = require('./routes/flatsRoutes');
const excelRoutes = require('./routes/excelRoutes');
const receiptsRoutes = require('./routes/receiptsRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const backupRoutes = require('./routes/backupRoutes');
const documentsRoutes = require('./routes/documentsRoutes');

function createApp() {
  getDb();
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, time: new Date().toISOString() });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/dashboard', requireAuth, dashboardRoutes);
  app.use('/api/flats', requireAuth, flatsRoutes);
  app.use('/api/excel', requireAuth, excelRoutes);
  app.use('/api/receipts', requireAuth, receiptsRoutes);
  app.use('/api/settings', requireAuth, requireAdmin, settingsRoutes);
  app.use('/api/backup', requireAuth, requireAdmin, backupRoutes);
  app.use('/api/documents', requireAuth, requireAdmin, documentsRoutes);

  const clientDist = path.resolve(__dirname, '..', 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use((err, req, res, next) => {
    console.error('Unhandled API error:', err);
    if (res.headersSent) return next(err);
    res.status(err.statusCode || 500).json({ error: err.message || 'Internal Server Error' });
  });

  return app;
}

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3001;
  const app = createApp();
  const server = app.listen(PORT, () => {
    console.log(`Shantam Nirvanta Receipt System running at http://localhost:${PORT}`);
  });

  const shutdown = async () => {
    server.close();
    await closeBrowser();
    closeDb();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = { createApp };
