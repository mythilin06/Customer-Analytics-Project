"""Auto-detect columns for Kaggle / generic customer datasets."""
import re
from typing import Any

import pandas as pd

COLUMN_ALIASES = {
    "customer_id": [
        "customerid", "customer_id", "cust_id", "user_id", "userid", "client_id",
        "account_id", "id", "member_id", "subscriber_id", "client",
    ],
    "amount": [
        "discounted_price", "actual_price", "amount", "transaction_amount",
        "revenue", "sales", "total_amount", "purchase_amount", "order_value",
        "price", "total_price", "spend", "monetary", "totalcharges", "total_charges",
    ],
    "rating": ["rating", "review_score", "score", "stars"],
    "quantity": ["quantity", "qty", "units", "item_count", "count"],
    "category": ["category", "product_category", "segment_name", "product", "item"],
    "region": ["region", "country", "state", "city", "location", "geo"],
    "tenure": ["tenure", "months", "membership_months", "customer_age_months"],
    "monthly_charges": ["monthlycharges", "monthly_charges", "monthly_fee", "mrr"],
    "contract": ["contract", "plan", "subscription_type"],
    "payment_method": ["paymentmethod", "payment_method", "payment"],
    "internet_service": ["internetservice", "internet_service", "service"],
    "churn": [
        "churn", "churned", "is_churn", "is_churned", "attrition", "exited",
        "left", "cancelled", "canceled", "target", "label",
    ],
    "gender": ["gender", "sex"],
    "age": ["age", "customer_age"],
    "credit_score": ["creditscore", "credit_score"],
    "balance": ["balance", "account_balance"],
    "num_products": ["numofproducts", "num_products", "products"],
    "is_active": ["isactivemember", "is_active", "active"],
}


def _norm(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", str(name).lower())


def detect_columns(df: pd.DataFrame) -> dict[str, str | None]:
    cols = {_norm(c): c for c in df.columns}
    mapping: dict[str, str | None] = {k: None for k in COLUMN_ALIASES}

    for field, aliases in COLUMN_ALIASES.items():
        for alias in aliases:
            key = _norm(alias)
            if key in cols:
                mapping[field] = cols[key]
                break

    if mapping["customer_id"] is None:
        for c in df.columns:
            if _norm(c) in ("id", "index") or c == df.columns[0]:
                mapping["customer_id"] = c
                break
        if mapping["customer_id"] is None:
            mapping["customer_id"] = "__synthetic_index__"

    return mapping


def parse_currency(series: pd.Series) -> pd.Series:
    s = series.astype(str).str.replace(r"[^\d.]", "", regex=True)
    return pd.to_numeric(s, errors="coerce")


def derive_churn_from_rating(rating: pd.Series, threshold: float = 3.0) -> pd.Series:
    r = pd.to_numeric(rating, errors="coerce")
    return (r < threshold).astype(int)


def coerce_churn(series: pd.Series) -> pd.Series:
    s = series.copy()
    if s.dtype == object or str(s.dtype) == "bool":
        truthy = {"yes", "true", "1", "y", "churned", "left", "exited", "cancelled", "canceled"}
        s = s.astype(str).str.strip().str.lower().isin(truthy).astype(int)
    else:
        s = pd.to_numeric(s, errors="coerce").fillna(0)
        s = (s > 0).astype(int)
    return s


def apply_mapping(df: pd.DataFrame, mapping: dict[str, str | None]) -> pd.DataFrame:
    out = pd.DataFrame(index=df.index)
    for field, col in mapping.items():
        if col is None:
            continue
        if col == "__synthetic_index__":
            out[field] = df.index.astype(str)
        elif col in df.columns:
            out[field] = df[col]

    if "churn" in out.columns:
        out["churn"] = coerce_churn(out["churn"])
    elif "rating" in out.columns:
        out["churn"] = derive_churn_from_rating(out["rating"])
    else:
        out["churn"] = 0

    numeric_fields = [
        "amount", "quantity", "tenure", "monthly_charges",
        "age", "credit_score", "balance", "num_products", "rating",
    ]
    for f in numeric_fields:
        if f in out.columns:
            if f == "amount" and out[f].dtype == object:
                out[f] = parse_currency(out[f])
            else:
                out[f] = pd.to_numeric(out[f], errors="coerce")

    if "amount" not in out.columns or out["amount"].isna().all():
        if "monthly_charges" in out.columns:
            out["amount"] = out["monthly_charges"]
        else:
            out["amount"] = 0.0

    out["raw"] = df.to_dict(orient="records")
    return out
