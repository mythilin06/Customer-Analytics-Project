# Big Data Customer Analytics Platform

Web-based platform for **any customer dataset** (Kaggle CSVs, Excel exports, JSON, Parquet, etc.). Runs ETL, customer segmentation, churn prediction, and interactive BI dashboards.

**Stack:** Node.js, Express, MongoDB, Python, Pandas, scikit-learn

**URL:** http://localhost:3000

---

## Features

- **Insert Dataset** — upload CSV, TSV, TXT, JSON, XLSX, XLS, Parquet, Feather, ORC, XML
- **Automated ETL** — cleaning, deduplication, column auto-mapping for common Kaggle schemas
- **Customer segmentation** — K-Means clustering with silhouette score
- **Churn prediction** — Random Forest (85%+ accuracy when labeled churn column exists)
- **Interactive dashboards** — segments, risk buckets, regional churn, retention insights

---

## Prerequisites

1. **Node.js** 18+ — https://nodejs.org/
2. **Python** 3.10+ — https://www.python.org/
3. **MongoDB** — local install or [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) free tier

---

## Setup (one time)

Open PowerShell in the project folder:

```powershell
cd "C:\Users\rahul\OneDrive\Desktop\Customer Analytics Project"
```

### 1. Install Node dependencies

```powershell
npm install
```

### 2. Install Python dependencies

```powershell
pip install -r python\requirements.txt
```

Or with a virtual environment:

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r python\requirements.txt
```

### 3. Configure environment

```powershell
copy .env.example .env
```

Edit `.env` if needed:

```
PORT=3000
MONGODB_URI=mongodb://127.0.0.1:27017/customer_analytics
PYTHON_PATH=python
```

If Python is not on PATH, set `PYTHON_PATH` to the full path, e.g. `C:\Python311\python.exe`.

### 4. Start MongoDB

- **Local:** start the MongoDB service (Windows Services → MongoDB Server), or run `mongod`
- **Atlas:** paste your connection string into `MONGODB_URI` in `.env`

---

## Pre-seed Customer Sales dataset (optional)

The project includes your **Customer Sales data.csv** (Amazon e-commerce) pre-processed with ETL, segmentation, and churn models:

```powershell
cd "C:\Users\rahul\OneDrive\Desktop\Customer Analytics Project"
npm run seed
```

This reads `seed-data\Customer Sales data.csv` (copied from Downloads), stores **1,465+ transactions** in MongoDB, and writes `data\seed-manifest.json`. The dashboard auto-loads this dataset on startup.

## Run the application

```powershell
cd "C:\Users\rahul\OneDrive\Desktop\Customer Analytics Project"
npm start
```

Open in your browser: **http://localhost:3000**

1. Click **Insert Dataset**
2. Choose a file (e.g. `sample-data\sample_customers.csv` or a Kaggle download)
3. Wait for processing (ETL + ML)
4. Select the dataset in the sidebar to view dashboards

---

## Kaggle datasets (examples)

Download any of these from [Kaggle](https://www.kaggle.com/) and upload via **Insert Dataset**:

| Dataset | Notes |
|---------|--------|
| [Telco Customer Churn](https://www.kaggle.com/datasets/blastchar/telco-customer-churn) | Best for churn accuracy demo |
| [Bank Customer Churn](https://www.kaggle.com/datasets/gauravduttakiit/bank-customer-churn-prediction) | Binary churn labels |
| [E-commerce Sales](https://www.kaggle.com/datasets/carrie1/ecommerce-data) | Transaction-style data |
| [Online Retail](https://www.kaggle.com/datasets/vijayuv/onlineretail) | High volume transactions |

The system **auto-detects** columns like `customerID`, `Churn`, `MonthlyCharges`, `tenure`, `region`, etc.

---

## API endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/health` | Server & MongoDB status |
| GET | `/api/datasets` | List datasets |
| POST | `/api/datasets/upload` | Upload file (`dataset` field) |
| GET | `/api/datasets/:id/dashboard` | Dashboard metrics |
| DELETE | `/api/datasets/:id` | Remove dataset |

---

## Troubleshooting

| Issue | Fix |
|-------|-----|
| `MongoDB offline` | Start MongoDB or fix `MONGODB_URI` |
| Python script fails | Run `pip install -r python\requirements.txt` |
| `python` not found | Set `PYTHON_PATH` in `.env` |
| Low model accuracy | Use a dataset with a clear **Churn** / **Exited** label column |
| Port in use | Change `PORT` in `.env` (default 3000) |

---

## Project structure

```
Customer Analytics Project/
├── server.js              # Express API (port 3000)
├── public/                # Web UI & dashboards
├── python/
│   ├── etl_pipeline.py    # ETL processing
│   ├── analytics_engine.py # Segmentation + churn ML
│   └── column_mapper.py   # Kaggle column detection
├── models/                # MongoDB schemas
├── uploads/               # Temporary uploads
└── sample-data/           # Sample CSV for testing
```
