"""
Customer segmentation (K-Means) and churn prediction (Random Forest).
Works with any mapped dataset; reports accuracy when churn labels exist.
"""
import argparse
import json
import sys

from json_utils import dumps_json
import warnings

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, classification_report, silhouette_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder, StandardScaler

from column_mapper import apply_mapping, detect_columns
from etl_pipeline import clean_dataframe, load_dataset

warnings.filterwarnings("ignore")


FEATURE_CANDIDATES = [
    "tenure", "monthly_charges", "amount", "quantity", "age",
    "credit_score", "balance", "num_products", "rating",
]


def build_feature_matrix(df: pd.DataFrame) -> tuple[pd.DataFrame, list[str]]:
    features = []
    data = pd.DataFrame(index=df.index)

    for col in FEATURE_CANDIDATES:
        if col in df.columns and pd.api.types.is_numeric_dtype(df[col]):
            data[col] = pd.to_numeric(df[col], errors="coerce").fillna(0)
            features.append(col)

    for col in ["contract", "payment_method", "internet_service", "region", "gender", "category"]:
        if col in df.columns:
            le = LabelEncoder()
            vals = df[col].astype(str).fillna("unknown")
            try:
                data[f"{col}_enc"] = le.fit_transform(vals)
                features.append(f"{col}_enc")
            except Exception:
                pass

    if not features:
        data["amount"] = pd.to_numeric(df.get("amount", 0), errors="coerce").fillna(0)
        features = ["amount"]

    return data[features], features


def run_segmentation(X: pd.DataFrame, n_clusters: int = 4) -> tuple[np.ndarray, float]:
    n = min(n_clusters, max(2, len(X) // 50))
    if len(X) < n * 2:
        n = 2
    scaler = StandardScaler()
    Xs = scaler.fit_transform(X)
    km = KMeans(n_clusters=n, random_state=42, n_init=10)
    labels = km.fit_predict(Xs)
    sil = 0.0
    if len(set(labels)) > 1 and len(X) > n:
        try:
            sil = float(silhouette_score(Xs, labels))
        except Exception:
            sil = 0.0
    return labels, sil


def run_churn_model(df: pd.DataFrame, X: pd.DataFrame) -> dict:
    y = df["churn"].astype(int)
    if y.nunique() < 2 or len(df) < 30:
        proba = np.full(len(df), float(y.mean()) if len(y) else 0.0)
        return {
            "accuracy": None,
            "report": {},
            "probabilities": proba.tolist(),
            "message": "Insufficient churn labels for supervised training; using base rate.",
        }

    try:
        X_train, X_test, y_train, y_test = train_test_split(
            X, y, test_size=0.25, random_state=42, stratify=y
        )
    except ValueError:
        X_train, X_test, y_train, y_test = train_test_split(
            X, y, test_size=0.25, random_state=42
        )

    clf = RandomForestClassifier(n_estimators=100, random_state=42, max_depth=12)
    clf.fit(X_train, y_train)
    preds = clf.predict(X_test)
    acc = float(accuracy_score(y_test, preds))
    report = classification_report(y_test, preds, output_dict=True, zero_division=0)

    all_proba = clf.predict_proba(X)[:, 1].tolist()

    return {
        "accuracy": round(acc * 100, 2),
        "report": report,
        "probabilities": all_proba,
        "message": "Churn model trained successfully.",
    }


def records_to_json(df: pd.DataFrame, segments, churn_proba) -> list[dict]:
    rows = []
    for i, row in df.iterrows():
        rec = {
            "customer_id": str(row.get("customer_id", i)),
            "amount": float(row["amount"]) if "amount" in row and pd.notna(row["amount"]) else 0,
            "quantity": float(row["quantity"]) if "quantity" in row and pd.notna(row.get("quantity")) else None,
            "category": str(row["category"]) if "category" in row and pd.notna(row.get("category")) else None,
            "region": str(row["region"]) if "region" in row and pd.notna(row.get("region")) else None,
            "tenure": float(row["tenure"]) if "tenure" in row and pd.notna(row.get("tenure")) else None,
            "monthly_charges": float(row["monthly_charges"]) if "monthly_charges" in row and pd.notna(row.get("monthly_charges")) else None,
            "total_charges": float(row.get("total_charges", row.get("amount", 0))) if pd.notna(row.get("total_charges", row.get("amount"))) else None,
            "contract": str(row["contract"]) if "contract" in row and pd.notna(row.get("contract")) else None,
            "payment_method": str(row["payment_method"]) if "payment_method" in row and pd.notna(row.get("payment_method")) else None,
            "internet_service": str(row["internet_service"]) if "internet_service" in row and pd.notna(row.get("internet_service")) else None,
            "churn": int(row.get("churn", 0)),
            "segment": int(segments[list(df.index).index(i)]),
            "churn_probability": round(float(churn_proba[list(df.index).index(i)]), 4),
            "raw": row.get("raw"),
        }
        rows.append(rec)
    return rows


def run_analytics(input_path: str, mapping_override: dict | None = None) -> dict:
    raw = load_dataset(input_path)
    cleaned = clean_dataframe(raw)
    mapping = mapping_override or detect_columns(cleaned)
    mapped = apply_mapping(cleaned, mapping)

    X, feature_names = build_feature_matrix(mapped)
    segments, silhouette = run_segmentation(X)
    churn_result = run_churn_model(mapped, X)

    proba = churn_result["probabilities"]
    records = []
    for idx in range(len(mapped)):
        row = mapped.iloc[idx]
        records.append({
            "customer_id": str(row.get("customer_id", idx)),
            "amount": float(row["amount"]) if pd.notna(row.get("amount")) else 0,
            "quantity": float(row["quantity"]) if "quantity" in row and pd.notna(row.get("quantity")) else None,
            "category": str(row["category"]) if "category" in row and pd.notna(row.get("category")) else None,
            "region": str(row["region"]) if "region" in row and pd.notna(row.get("region")) else None,
            "tenure": float(row["tenure"]) if "tenure" in row and pd.notna(row.get("tenure")) else None,
            "monthly_charges": float(row["monthly_charges"]) if "monthly_charges" in row and pd.notna(row.get("monthly_charges")) else None,
            "total_charges": None,
            "contract": str(row["contract"]) if "contract" in row and pd.notna(row.get("contract")) else None,
            "payment_method": str(row["payment_method"]) if "payment_method" in row and pd.notna(row.get("payment_method")) else None,
            "internet_service": str(row["internet_service"]) if "internet_service" in row and pd.notna(row.get("internet_service")) else None,
            "churn": int(row.get("churn", 0)),
            "segment": int(segments[idx]),
            "churn_probability": round(float(proba[idx]), 4),
            "raw": row.get("raw"),
        })

    segment_stats = []
    for s in sorted(set(segments)):
        mask = segments == s
        segment_stats.append({
            "segment": int(s),
            "count": int(mask.sum()),
            "avg_amount": float(mapped.loc[mask, "amount"].mean()) if "amount" in mapped else 0,
            "churn_rate": float(mapped.loc[mask, "churn"].mean() * 100),
        })

    accuracy = churn_result.get("accuracy")
    if accuracy is None and mapped["churn"].nunique() > 1:
        preds = (np.array(proba) >= 0.5).astype(int)
        accuracy = round(float(accuracy_score(mapped["churn"], preds)) * 100, 2)

    analytics = {
        "segmentation": {
            "n_clusters": int(len(set(segments))),
            "silhouette": round(silhouette, 4),
            "segments": segment_stats,
            "features_used": feature_names,
        },
        "churn": {
            "accuracy": accuracy,
            "report": churn_result.get("report", {}),
            "message": churn_result.get("message", ""),
            "high_risk_count": int(sum(1 for p in proba if p >= 0.75)),
        },
        "summary": {
            "total_records": len(records),
            "churn_rate_pct": round(float(mapped["churn"].mean() * 100), 2),
        },
    }

    return {"records": records, "analytics": analytics}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--dataset-id", default="")
    parser.add_argument("--mapping", default="{}")
    args = parser.parse_args()

    try:
        mapping = json.loads(args.mapping) if args.mapping else None
        result = run_analytics(args.input, mapping)
        print(dumps_json(result))
    except Exception as e:
        print(dumps_json({"error": str(e)}), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
