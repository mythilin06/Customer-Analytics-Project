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
