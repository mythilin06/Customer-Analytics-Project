require('dotenv').config();
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const mongoose = require('mongoose');

const { connectDB } = require('./config/db');
const Dataset = require('./models/Dataset');
const Transaction = require('./models/Transaction');

const PORT = Number(process.env.PORT) || 3000;
const PYTHON = process.env.PYTHON_PATH || (process.platform === 'win32' ? 'py' : 'python');
const UPLOAD_DIR = path.join(__dirname, 'uploads');

const ALLOWED_EXTENSIONS = [
  '.csv',
  '.tsv',
  '.txt',
  '.json',
  '.xlsx',
  '.xls',
  '.parquet',
  '.feather',
  '.orc',
  '.xml',
  '.data',
];

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safe}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 200 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ext || ALLOWED_EXTENSIONS.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported file type. Allowed: ${ALLOWED_EXTENSIONS.join(', ')}`));
    }
  },
});

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function runPython(scriptName, args) {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(__dirname, 'python', scriptName);
    const proc = spawn(PYTHON, [scriptPath, ...args], { cwd: path.join(__dirname, 'python') });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    proc.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(stderr || `Python exited with code ${code}`));
        return;
      }
      try {
        const jsonStart = stdout.indexOf('{');
        const jsonArrStart = stdout.indexOf('[');
        let payload = stdout.trim();
        if (jsonStart >= 0 && (jsonArrStart < 0 || jsonStart < jsonArrStart)) {
          payload = stdout.slice(jsonStart);
        } else if (jsonArrStart >= 0) {
          payload = stdout.slice(jsonArrStart);
        }
        resolve(JSON.parse(payload));
      } catch (e) {
        reject(new Error(`Failed to parse Python output: ${e.message}\n${stdout}`));
      }
    });
  });
}

app.get('/api/seed/default', (_req, res) => {
  const manifestPath = path.join(__dirname, 'data', 'seed-manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return res.status(404).json({ error: 'No seed manifest' });
  }
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    res.json({ datasetId: manifest.datasetId, name: manifest.name, seededAt: manifest.seededAt });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/health', async (_req, res) => {
  res.json({
    ok: true,
    mongo: mongoose.connection.readyState === 1,
    port: PORT,
    allowedExtensions: ALLOWED_EXTENSIONS,
  });
});

app.get('/api/datasets', async (_req, res) => {
  const datasets = await Dataset.find().sort({ createdAt: -1 }).lean();
  res.json(datasets);
});

app.get('/api/datasets/:id', async (req, res) => {
  const dataset = await Dataset.findById(req.params.id).lean();
  if (!dataset) return res.status(404).json({ error: 'Dataset not found' });
  res.json(dataset);
});

app.get('/api/datasets/:id/dashboard', async (req, res) => {
  const dataset = await Dataset.findById(req.params.id).lean();
  if (!dataset) return res.status(404).json({ error: 'Dataset not found' });

  const datasetId = new mongoose.Types.ObjectId(req.params.id);
  const total = await Transaction.countDocuments({ datasetId });
  const churned = await Transaction.countDocuments({ datasetId, churn: 1 });
  const segments = await Transaction.aggregate([
    { $match: { datasetId, segment: { $ne: null } } },
    { $group: { _id: '$segment', count: { $sum: 1 }, avgAmount: { $avg: '$amount' } } },
    { $sort: { _id: 1 } },
  ]);
  const byRegion = await Transaction.aggregate([
    { $match: { datasetId, region: { $nin: [null, ''] } } },
    { $group: { _id: '$region', count: { $sum: 1 }, churnRate: { $avg: '$churn' } } },
    { $sort: { count: -1 } },
    { $limit: 10 },
  ]);
  const riskBuckets = await Transaction.aggregate([
    { $match: { datasetId, churnProbability: { $ne: null } } },
    {
      $bucket: {
        groupBy: '$churnProbability',
        boundaries: [0, 0.25, 0.5, 0.75, 1.01],
        default: 'unknown',
        output: { count: { $sum: 1 } },
      },
    },
  ]);

  res.json({
    dataset,
    stats: {
      totalRecords: total,
      churnedCount: churned,
      churnRate: total ? (churned / total) * 100 : 0,
      modelAccuracy: dataset.analytics?.churn?.accuracy ?? null,
      segmentationSilhouette: dataset.analytics?.segmentation?.silhouette ?? null,
    },
    segments,
    byRegion,
    riskBuckets,
    analytics: dataset.analytics || {},
    etlSummary: dataset.etlSummary || {},
  });
});

app.post('/api/datasets/upload', upload.single('dataset'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded. Use field name "dataset".' });
    }

    const ext = path.extname(req.file.originalname).toLowerCase() || '.csv';
    const dataset = await Dataset.create({
      name: path.parse(req.file.originalname).name,
      originalFilename: req.file.originalname,
      fileType: ext,
      status: 'processing',
    });

    res.json({ message: 'Upload received. Processing started.', datasetId: dataset._id });

    processDataset(dataset._id, req.file.path, req.file.originalname).catch(async (err) => {
      console.error('Pipeline error:', err);
      await Dataset.findByIdAndUpdate(dataset._id, {
        status: 'failed',
        errorMessage: err.message,
      });
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

async function processDataset(datasetId, filePath, originalName) {
  const etlResult = await runPython('etl_pipeline.py', [
    '--input',
    filePath,
    '--dataset-id',
    datasetId.toString(),
  ]);

  await Dataset.findByIdAndUpdate(datasetId, {
    rowCount: etlResult.row_count,
    columnCount: etlResult.columns?.length || 0,
    columns: etlResult.columns,
    columnMapping: etlResult.column_mapping,
    etlSummary: etlResult.summary,
    sampleRows: etlResult.sample_rows?.slice(0, 5),
  });

  const analyticsResult = await runPython('analytics_engine.py', [
    '--input',
    filePath,
    '--dataset-id',
    datasetId.toString(),
    '--mapping',
    JSON.stringify(etlResult.column_mapping),
  ]);

  const bulk = analyticsResult.records.map((r) => ({
    insertOne: {
      document: {
        datasetId,
        customerId: String(r.customer_id ?? r.customerId ?? ''),
        amount: r.amount,
        quantity: r.quantity,
        category: r.category,
        region: r.region,
        tenure: r.tenure,
        monthlyCharges: r.monthly_charges,
        totalCharges: r.total_charges,
        contract: r.contract,
        paymentMethod: r.payment_method,
        internetService: r.internet_service,
        churn: r.churn ?? 0,
        segment: r.segment,
        churnProbability: r.churn_probability,
        raw: r.raw,
      },
    },
  }));

  if (bulk.length) {
    const chunkSize = 1000;
    for (let i = 0; i < bulk.length; i += chunkSize) {
      await Transaction.bulkWrite(bulk.slice(i, i + chunkSize));
    }
  }

  await Dataset.findByIdAndUpdate(datasetId, {
    status: 'ready',
    analytics: analyticsResult.analytics,
    etlSummary: {
      ...etlResult.summary,
      processed_transactions: analyticsResult.records.length,
    },
  });

  try {
    fs.unlinkSync(filePath);
  } catch (_) {
    /* ignore cleanup errors */
  }

  console.log(`Dataset ready: ${originalName} (${analyticsResult.records.length} records)`);
}

app.delete('/api/datasets/:id', async (req, res) => {
  const datasetId = req.params.id;
  await Transaction.deleteMany({ datasetId });
  await Dataset.findByIdAndDelete(datasetId);
  res.json({ message: 'Dataset deleted' });
});

app.use((err, _req, res, _next) => {
  res.status(500).json({ error: err.message });
});

async function start() {
  try {
    await connectDB();
  } catch (err) {
    console.warn('MongoDB unavailable — starting without DB:', err.message);
  }

  const server = app.listen(PORT, () => {
    console.log(`Customer Analytics Platform: http://localhost:${PORT}`);
    console.log(`Allowed dataset extensions: ${ALLOWED_EXTENSIONS.join(', ')}`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `Port ${PORT} is already in use. This project is configured to run on port ${PORT} so it does not mix with other local apps.`
      );
      process.exit(1);
    }
    console.error('Server failed:', err);
    process.exit(1);
  });
}

start();
