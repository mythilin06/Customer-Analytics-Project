"""
ETL pipeline for customer / transaction datasets (Kaggle-compatible).
Reads multiple file formats, cleans data, outputs JSON for Node.js.
"""
import argparse
import sys

from json_utils import dumps_json
from pathlib import Path

import numpy as np
import pandas as pd

from column_mapper import apply_mapping, detect_columns


def load_dataset(path: str) -> pd.DataFrame:
    p = Path(path)
    ext = p.suffix.lower()

    if ext in (".csv", ".txt", ".data"):
        for sep in [",", ";", "\t", "|"]:
            try:
                df = pd.read_csv(path, sep=sep, encoding="utf-8", on_bad_lines="skip")
                if df.shape[1] > 1:
                    return df
            except Exception:
                continue
        return pd.read_csv(path, encoding="utf-8", on_bad_lines="skip", engine="python")

    if ext == ".tsv":
        return pd.read_csv(path, sep="\t", encoding="utf-8", on_bad_lines="skip")

    if ext == ".json":
        return pd.read_json(path)

    if ext in (".xlsx", ".xls"):
        return pd.read_excel(path)

    if ext == ".parquet":
        return pd.read_parquet(path)

    if ext == ".feather":
        return pd.read_feather(path)

    if ext == ".orc":
        return pd.read_orc(path)

    if ext == ".xml":
        return pd.read_xml(path)

    raise ValueError(f"Unsupported extension: {ext}")


def clean_dataframe(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df.columns = [str(c).strip() for c in df.columns]
    df = df.dropna(how="all")
    df = df.drop_duplicates()

    for col in df.select_dtypes(include=["object"]).columns:
        df[col] = df[col].astype(str).str.strip()
        df[col] = df[col].replace({"": np.nan, "nan": np.nan, "None": np.nan, "null": np.nan})

    return df.reset_index(drop=True)


def run_etl(input_path: str) -> dict:
    raw = load_dataset(input_path)
    cleaned = clean_dataframe(raw)
    mapping = detect_columns(cleaned)
    mapped = apply_mapping(cleaned, mapping)

    null_pct = {c: float(mapped[c].isna().mean() * 100) for c in mapped.columns if c != "raw"}
    numeric_cols = mapped.select_dtypes(include=[np.number]).columns.tolist()

    summary = {
        "rows_in": int(len(raw)),
        "rows_out": int(len(mapped)),
        "duplicates_removed": int(len(raw) - len(cleaned)),
        "null_percentages": null_pct,
        "numeric_columns": numeric_cols,
        "has_churn_label": bool(mapped["churn"].nunique() > 1) if "churn" in mapped.columns else False,
    }

    sample = []
    for _, row in mapped.head(5).iterrows():
        item = {k: (None if pd.isna(v) else v) for k, v in row.items() if k != "raw"}
        sample.append(item)

    return {
        "row_count": len(mapped),
        "columns": list(mapped.columns),
        "column_mapping": mapping,
        "summary": summary,
        "sample_rows": sample,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--dataset-id", default="")
    args = parser.parse_args()

    try:
        result = run_etl(args.input)
        print(dumps_json(result))
    except Exception as e:
        print(dumps_json({"error": str(e)}), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
