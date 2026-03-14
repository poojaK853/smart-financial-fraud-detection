import pandas as pd
import numpy as np
import os
from sklearn.model_selection import train_test_split, StratifiedKFold, cross_val_score
from sklearn.ensemble import RandomForestClassifier, GradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, roc_auc_score
from sklearn.preprocessing import LabelEncoder, StandardScaler
from sklearn.pipeline import Pipeline
import joblib
import warnings
warnings.filterwarnings("ignore")

print("=" * 60)
print("SENTINEL — Model Training")
print("=" * 60)

data_path = os.environ.get("FRAUD_DATA_PATH", "../data/transactions.csv")
print(f"\nLoading dataset from: {data_path}")
df = pd.read_csv(data_path, nrows=100000)
print(f"Loaded: {df.shape[0]:,} rows × {df.shape[1]} columns")

# ── Detect target ──────────────────────────────────────────
if "Class" in df.columns:
    target = "Class"
elif "is_fraud" in df.columns:
    target = "is_fraud"
elif "isFraud" in df.columns:
    target = "isFraud"
else:
    print("Available columns:", df.columns.tolist())
    raise ValueError("Target column not found. Expected 'Class', 'is_fraud', or 'isFraud'.")

print(f"Target column: '{target}'")

# ── Class distribution ─────────────────────────────────────
fraud_count = df[target].sum()
total = len(df)
fraud_pct = fraud_count / total * 100
print(f"\nClass distribution:")
print(f"  Legitimate : {total - fraud_count:,} ({100 - fraud_pct:.2f}%)")
print(f"  Fraudulent : {fraud_count:,} ({fraud_pct:.2f}%)")

if fraud_count == 0:
    raise ValueError("No fraud cases found in dataset! Check your target column or data.")

# ── Clean ──────────────────────────────────────────────────
df = df.drop_duplicates()
df = df.dropna(subset=[target])
print(f"\nAfter cleaning: {df.shape[0]:,} rows")

# ── Parse transaction_time ─────────────────────────────────
if "transaction_time" in df.columns:
    try:
        df["transaction_time"] = pd.to_datetime(df["transaction_time"])
        df["transaction_hour"]      = df["transaction_time"].dt.hour
        df["transaction_dayofweek"] = df["transaction_time"].dt.dayofweek
        df["transaction_month"]     = df["transaction_time"].dt.month
        df = df.drop(columns=["transaction_time"])
        print("Parsed transaction_time → hour, dayofweek, month")
    except Exception:
        df["transaction_time"] = pd.to_numeric(df["transaction_time"], errors="coerce")
        df = df.dropna(subset=["transaction_time"])

# ── Encode categoricals ────────────────────────────────────
categorical_cols = df.select_dtypes(include=["object"]).columns.tolist()
if target in categorical_cols:
    categorical_cols.remove(target)

encoders = {}
for col in categorical_cols:
    le = LabelEncoder()
    df[col] = le.fit_transform(df[col].astype(str))
    encoders[col] = le

if categorical_cols:
    print(f"Encoded categorical columns: {categorical_cols}")

# ── Features / target ──────────────────────────────────────
X = df.drop(target, axis=1)
y = df[target].astype(int)
feature_names = X.columns.tolist()

print(f"\nFeature count: {len(feature_names)}")
print(f"Features: {feature_names}")

# ── Oversample minority class (manual SMOTE-lite) ──────────
# If fraud < 10% of data, duplicate fraud rows so model learns properly
fraud_ratio = y.sum() / len(y)
if fraud_ratio < 0.10:
    print(f"\nFraud ratio is only {fraud_ratio:.2%} — oversampling fraud cases...")
    X_fraud = X[y == 1]
    y_fraud = y[y == 1]
    # Repeat fraud samples to reach ~20% of dataset
    target_fraud = int(len(y) * 0.20)
    repeat_times = max(1, target_fraud // len(X_fraud))
    X_fraud_up = pd.concat([X_fraud] * repeat_times, ignore_index=True)
    y_fraud_up = pd.concat([y_fraud] * repeat_times, ignore_index=True)
    X = pd.concat([X, X_fraud_up], ignore_index=True)
    y = pd.concat([y, y_fraud_up], ignore_index=True)
    print(f"After oversampling: {y.sum():,} fraud / {(y==0).sum():,} legitimate")

# ── Train / test split ─────────────────────────────────────
X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)
print(f"\nTrain: {len(X_train):,} | Test: {len(X_test):,}")

# ── Train multiple models, pick best ──────────────────────
print("\nTraining models...")

models = {
    "Random Forest": RandomForestClassifier(
        n_estimators=100,
        max_depth=12,
        class_weight="balanced",
        random_state=42,
        n_jobs=-1,
    ),
    "Gradient Boosting": GradientBoostingClassifier(
        n_estimators=100,
        max_depth=5,
        learning_rate=0.1,
        random_state=42,
    ),
    "Logistic Regression": Pipeline([
        ("scaler", StandardScaler()),
        ("clf", LogisticRegression(
            class_weight="balanced",
            max_iter=500,
            random_state=42,
        )),
    ]),
}

results = {}
for name, clf in models.items():
    clf.fit(X_train, y_train)
    pred  = clf.predict(X_test)
    prob  = clf.predict_proba(X_test)[:, 1]
    auc   = roc_auc_score(y_test, prob)
    report = classification_report(y_test, pred, output_dict=True)
    f1    = report.get("1", report.get("macro avg", {})).get("f1-score", 0)
    recall = report.get("1", report.get("macro avg", {})).get("recall", 0)
    results[name] = {"model": clf, "f1": f1, "auc": auc, "recall": recall, "pred": pred, "prob": prob}
    print(f"\n  {name}:")
    print(f"    AUC-ROC : {auc:.4f}")
    print(f"    F1 (fraud): {f1:.4f}")
    print(f"    Recall (fraud): {recall:.4f}")
    print(classification_report(y_test, pred, target_names=["Legitimate", "Fraudulent"]))

# ── Pick best by AUC ───────────────────────────────────────
best_name = max(results, key=lambda k: results[k]["auc"])
best = results[best_name]
print(f"\n{'='*60}")
print(f"Best model: {best_name}  (AUC={best['auc']:.4f})")
print(f"{'='*60}")

# Confusion matrix
cm = confusion_matrix(y_test, best["pred"])
print(f"\nConfusion Matrix:")
print(f"  True Negatives  (correct legitimate): {cm[0][0]:,}")
print(f"  False Positives (false alarms):        {cm[0][1]:,}")
print(f"  False Negatives (missed fraud):        {cm[1][0]:,}")
print(f"  True Positives  (caught fraud):        {cm[1][1]:,}")

# ── Save ───────────────────────────────────────────────────
os.makedirs("../models", exist_ok=True)
joblib.dump(best["model"], "../models/fraud_model.joblib")
joblib.dump(encoders,      "../models/label_encoders.joblib")
joblib.dump(feature_names, "../models/feature_names.joblib")

print(f"\nSaved: fraud_model.joblib, label_encoders.joblib, feature_names.joblib")
print("\nTraining complete! You can now start the API with:")
print("  uvicorn main:app --reload")