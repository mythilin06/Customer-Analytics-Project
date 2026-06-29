/**
 * Pre-seed MongoDB with processed outputs from a CSV dataset.
 * Usage: node scripts/seed-dataset.js [path-to-csv]
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const mongoose = require('mongoose');

const { connectDB } = require('../config/db');
const Dataset = require('../models/Dataset');
const Transaction = require('../models/Transaction');

const PYTHON = process.env.PYTHON_PATH || (process.platform === 'win32' ? 'py' : 'python');
const DEFAULT_CSV = path.join(__dirname, '..', 'seed-data', 'Customer Sales data.csv');
const SOURCE_CSV =
  process.argv[2] ||
  (fs.existsSync(DEFAULT_CSV)
    ? DEFAULT_CSV
    : 'C:\\Users\\rahul\\Downloads\\Customer Sales data.csv');

function runPython(scriptName, args) {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(__dirname, '..', 'python', scriptName);
    const proc = spawn(PYTHON, [scriptPath, ...args], {
      cwd: path.join(__dirname, '..', 'python'),
    });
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
        reject(new Error(`Failed to parse Python output: ${e.message}`));
      }
    });
  });
}

async function seed() {
  if (!fs.existsSync(SOURCE_CSV)) {
    console.error('CSV not found:', SOURCE_CSV);
    process.exit(1);
  }

  console.log('Seeding from:', SOURCE_CSV);
  await connectDB();

  const existing = await Dataset.findOne({
    originalFilename: path.basename(SOURCE_CSV),
    status: 'ready',
  });
  if (existing) {
    console.log('Removing previous seed:', existing._id);
    await Transaction.deleteMany({ datasetId: existing._id });
    await Dataset.findByIdAndDelete(existing._id);
  }

  const dataset = await Dataset.create({
    name: 'Customer Sales Data (Amazon)',
    originalFilename: path.basename(SOURCE_CSV),
    fileType: '.csv',
    status: 'processing',
  });

  console.log('Running ETL...');
  const etlResult = await runPython('etl_pipeline.py', ['--input', SOURCE_CSV, '--dataset-id', dataset._id.toString()]);

  console.log('Running analytics (segmentation + churn)...');
  const analyticsResult = await runPython('analytics_engine.py', [
    '--input',
    SOURCE_CSV,
    '--dataset-id',
    dataset._id.toString(),
    '--mapping',
    JSON.stringify(etlResult.column_mapping),
  ]);

  console.log(`Inserting ${analyticsResult.records.length} records...`);
  const bulk = analyticsResult.records.map((r) => ({
    insertOne: {
      document: {
        datasetId: dataset._id,
        customerId: String(r.customer_id ?? ''),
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

  const chunkSize = 1000;
  for (let i = 0; i < bulk.length; i += chunkSize) {
    await Transaction.bulkWrite(bulk.slice(i, i + chunkSize));
  }

  await Dataset.findByIdAndUpdate(dataset._id, {
    status: 'ready',
    rowCount: etlResult.row_count,
    columnCount: etlResult.columns?.length || 0,
    columns: etlResult.columns,
    columnMapping: etlResult.column_mapping,
    etlSummary: {
      ...etlResult.summary,
      processed_transactions: analyticsResult.records.length,
      seeded: true,
      source_path: SOURCE_CSV,
    },
    analytics: analyticsResult.analytics,
    sampleRows: etlResult.sample_rows?.slice(0, 5),
  });

  const manifestDir = path.join(__dirname, '..', 'data');
  if (!fs.existsSync(manifestDir)) fs.mkdirSync(manifestDir, { recursive: true });
  const manifest = {
    datasetId: dataset._id.toString(),
    name: dataset.name,
    rowCount: etlResult.row_count,
    analytics: analyticsResult.analytics,
    etlSummary: etlResult.summary,
    columnMapping: etlResult.column_mapping,
    seededAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(manifestDir, 'seed-manifest.json'), JSON.stringify(manifest, null, 2));

  console.log('\nSeed complete.');
  console.log('Dataset ID:', dataset._id.toString());
  console.log('Records:', analyticsResult.records.length);
  console.log('Churn model accuracy:', analyticsResult.analytics?.churn?.accuracy ?? 'N/A');
  console.log('Manifest: data/seed-manifest.json');
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
