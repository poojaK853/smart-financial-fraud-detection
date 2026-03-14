from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import List, Optional
import joblib
import pandas as pd
import numpy as np
import os
import json
import uuid
from datetime import datetime, timedelta
import statistics

app = FastAPI(title="SENTINEL Fraud Detection API", version="3.0")

app.add_middleware(
    CORSMiddleware, allow_origins=["*"],
    allow_methods=["*"], allow_headers=["*"],
)

# ── Load model ─────────────────────────────────
MODEL_DIR = os.path.join(os.path.dirname(__file__), "..", "models")
model         = joblib.load(os.path.join(MODEL_DIR, "fraud_model.joblib"))
encoders      = joblib.load(os.path.join(MODEL_DIR, "label_encoders.joblib"))
feature_names = joblib.load(os.path.join(MODEL_DIR, "feature_names.joblib"))

# ── In-memory store ────────────────────────────
prediction_history: List[dict] = []
alerts: List[dict] = []

# ── Schemas ────────────────────────────────────
class Transaction(BaseModel):
    # User-friendly fields
    amount: float = Field(..., gt=0)
    transaction_time: Optional[str] = None
    location: Optional[str] = None
    payment_method: Optional[str] = None
    user_age: Optional[int] = None
    user_country: Optional[str] = None
    device_type: Optional[str] = None
    # PaySim / balance fields
    step: Optional[int] = 1
    type: Optional[str] = None
    oldbalanceOrg: Optional[float] = 0.0
    newbalanceOrig: Optional[float] = 0.0
    oldbalanceDest: Optional[float] = 0.0
    newbalanceDest: Optional[float] = 0.0
    isFlaggedFraud: Optional[int] = 0
    # Extra context
    merchant_category: Optional[str] = None
    transaction_note: Optional[str] = None

class BulkTransaction(BaseModel):
    transactions: List[Transaction]

class FeedbackRequest(BaseModel):
    transaction_id: str
    actual_fraud: bool
    notes: Optional[str] = None

# ── Helpers ────────────────────────────────────
FRAUD_INSIGHTS = [
    {"type": "Large Transfers",      "description": "Fraudsters move large amounts via TRANSFER then CASH_OUT to drain accounts completely.", "prevention": "Monitor transfers above $100,000 and verify with account holder before processing.", "severity": "High"},
    {"type": "Balance Draining",     "description": "Fraud often empties the sender's account — old balance minus amount drops to near zero.", "prevention": "Flag transactions where newbalanceOrig drops to 0 after a large transfer.", "severity": "High"},
    {"type": "Cash-Out Fraud",       "description": "CASH_OUT transactions immediately following a TRANSFER are a classic two-step fraud pattern.", "prevention": "Correlate TRANSFER and CASH_OUT events from the same account within 24 hours.", "severity": "Medium"},
    {"type": "Identity Theft",       "description": "Stolen credentials used to initiate transactions from unusual devices or locations.", "prevention": "Enable multi-factor authentication and monitor for unusual device/location combinations.", "severity": "High"},
    {"type": "Phishing",             "description": "Deceptive messages trick users into revealing credentials or authorizing fraudulent transfers.", "prevention": "Never click unsolicited links. Always verify sender identity before authorizing payments.", "severity": "Medium"},
    {"type": "Account Takeover",     "description": "Attackers gain access to legitimate accounts and quickly drain funds via multiple transactions.", "prevention": "Monitor for multiple high-value transactions in short timeframes and flag velocity anomalies.", "severity": "High"},
    {"type": "Synthetic Identity",   "description": "Fraudsters create fake identities combining real and fictitious information to open accounts.", "prevention": "Use KYC verification and cross-reference multiple identity data points during onboarding.", "severity": "Medium"},
    {"type": "Money Laundering",     "description": "Structuring many small transactions to avoid reporting thresholds and disguise illicit funds.", "prevention": "Monitor transaction frequency patterns and flag structuring behavior.", "severity": "High"},
]

TYPE_MAP = {
    "TRANSFER": "bank_transfer", "CASH_OUT": "cash",
    "PAYMENT": "digital_wallet", "CASH_IN": "credit_card", "DEBIT": "debit_card",
}
REVERSE_TYPE_MAP = {v: k for k, v in TYPE_MAP.items()}

def preprocess(data: Transaction) -> pd.DataFrame:
    txn_type = data.type or REVERSE_TYPE_MAP.get(data.payment_method or "", "PAYMENT")

    # Parse time features
    step = data.step or 1
    txn_hour = 12
    txn_dow  = 0
    txn_month = 1
    if data.transaction_time:
        try:
            dt = pd.to_datetime(data.transaction_time)
            txn_hour  = dt.hour
            txn_dow   = dt.dayofweek
            txn_month = dt.month
            step = dt.hour + 1
        except Exception:
            pass

    row = {
        "step":           step,
        "type":           txn_type,
        "amount":         data.amount,
        "nameOrig":       "C_unknown",
        "oldbalanceOrg":  data.oldbalanceOrg or 0.0,
        "newbalanceOrig": data.newbalanceOrig or 0.0,
        "nameDest":       "C_unknown",
        "oldbalanceDest": data.oldbalanceDest or 0.0,
        "newbalanceDest": data.newbalanceDest or 0.0,
        "isFlaggedFraud": data.isFlaggedFraud or 0,
        "transaction_hour":      txn_hour,
        "transaction_dayofweek": txn_dow,
        "transaction_month":     txn_month,
    }

    for col, le in encoders.items():
        if col in row:
            val = str(row[col])
            row[col] = int(le.transform([val])[0]) if val in le.classes_ else 0

    df = pd.DataFrame([row])
    for col in feature_names:
        if col not in df.columns:
            df[col] = 0
    df = df[feature_names]
    return df

def risk_label(prob: float) -> str:
    if prob < 0.35: return "Low"
    if prob < 0.65: return "Medium"
    return "High"

def risk_score(prob: float) -> int:
    return min(100, int(prob * 100))

def build_explanation(is_fraud: bool, prob: float, data: Transaction) -> str:
    balance_drained = (data.oldbalanceOrg or 0) > 0 and (data.newbalanceOrig or 0) == 0
    large_amount    = data.amount > 100_000
    txn_type = data.type or REVERSE_TYPE_MAP.get(data.payment_method or "", "UNKNOWN")
    high_risk_type  = txn_type in ("TRANSFER", "CASH_OUT")

    if is_fraud:
        reasons = []
        if high_risk_type:    reasons.append(f"high-risk transaction type ({txn_type})")
        if large_amount:      reasons.append(f"unusually large amount (${data.amount:,.2f})")
        if balance_drained:   reasons.append("sender account fully drained after transaction")
        if data.isFlaggedFraud: reasons.append("pre-flagged by system rules")
        reason_str = "; ".join(reasons) if reasons else "anomalous pattern detected"
        return f"FRAUD DETECTED with {prob:.0%} confidence. Key indicators: {reason_str}. Immediate review recommended."
    return (
        f"Transaction appears legitimate ({prob:.0%} fraud probability). "
        f"Amount ${data.amount:,.2f} with normal transaction characteristics detected."
    )

def build_risk_factors(data: Transaction, prob: float) -> list:
    factors = []
    balance_drained = (data.oldbalanceOrg or 0) > 0 and (data.newbalanceOrig or 0) == 0
    txn_type = data.type or REVERSE_TYPE_MAP.get(data.payment_method or "", "UNKNOWN")

    if data.amount > 200_000:
        factors.append({"factor": "Very Large Amount", "weight": "High", "detail": f"${data.amount:,.2f} exceeds high-risk threshold"})
    elif data.amount > 50_000:
        factors.append({"factor": "Large Amount", "weight": "Medium", "detail": f"${data.amount:,.2f} above average"})

    if txn_type in ("TRANSFER", "CASH_OUT"):
        factors.append({"factor": "High-Risk Type", "weight": "High", "detail": f"{txn_type} transactions have elevated fraud rates"})

    if balance_drained:
        factors.append({"factor": "Account Drained", "weight": "High", "detail": "Sender balance reduced to zero"})

    if data.isFlaggedFraud:
        factors.append({"factor": "System Flag", "weight": "High", "detail": "Pre-flagged by automated rule engine"})

    dest_unchanged = (data.oldbalanceDest or 0) == (data.newbalanceDest or 0) and data.amount > 0
    if dest_unchanged and txn_type in ("TRANSFER", "CASH_OUT"):
        factors.append({"factor": "Destination Anomaly", "weight": "Medium", "detail": "Receiver balance did not increase as expected"})

    if not factors:
        factors.append({"factor": "Normal Pattern", "weight": "Low", "detail": "No significant risk indicators detected"})

    return factors

# ── Routes ─────────────────────────────────────

@app.get("/")
def home():
    return {"message": "SENTINEL Fraud Detection API v3.0", "docs": "/docs"}

@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "model_loaded": model is not None,
        "features": len(feature_names),
        "predictions_made": len(prediction_history),
        "timestamp": datetime.utcnow().isoformat(),
    }

@app.post("/api/predict")
def predict(data: Transaction):
    df    = preprocess(data)
    pred  = int(model.predict(df)[0])
    prob  = float(model.predict_proba(df)[0][1])
    fraud = bool(pred)
    risk  = risk_label(prob)
    score = risk_score(prob)
    expl  = build_explanation(fraud, prob, data)
    factors = build_risk_factors(data, prob)
    txn_id = str(uuid.uuid4())[:8].upper()

    record = {
        "id":                txn_id,
        "timestamp":         datetime.utcnow().isoformat(),
        "amount":            data.amount,
        "type":              data.type or data.payment_method or "UNKNOWN",
        "location":          data.location or "—",
        "user_age":          data.user_age,
        "device_type":       data.device_type,
        "is_fraud":          fraud,
        "fraud_probability": round(prob, 4),
        "risk_level":        risk,
        "risk_score":        score,
        "explanation":       expl,
        "risk_factors":      factors,
        "feedback":          None,
    }
    prediction_history.append(record)

    # Auto-create alert for high-risk
    if fraud or prob >= 0.65:
        alerts.append({
            "id":        txn_id,
            "timestamp": record["timestamp"],
            "severity":  "Critical" if fraud else "Warning",
            "message":   f"High-risk transaction #{txn_id} — {prob:.0%} fraud probability, ${data.amount:,.2f}",
            "resolved":  False,
        })

    return {
        "transaction_id":    txn_id,
        "is_fraud":          fraud,
        "fraud_probability": round(prob, 4),
        "risk_score":        score,
        "risk_level":        risk,
        "explanation":       expl,
        "risk_factors":      factors,
    }

@app.post("/api/predict/bulk")
def predict_bulk(data: BulkTransaction):
    if len(data.transactions) > 100:
        raise HTTPException(status_code=400, detail="Max 100 transactions per bulk request")
    results = []
    for txn in data.transactions:
        df    = preprocess(txn)
        pred  = int(model.predict(df)[0])
        prob  = float(model.predict_proba(df)[0][1])
        fraud = bool(pred)
        risk  = risk_label(prob)
        txn_id = str(uuid.uuid4())[:8].upper()
        record = {
            "id": txn_id, "timestamp": datetime.utcnow().isoformat(),
            "amount": txn.amount, "type": txn.type or txn.payment_method or "UNKNOWN",
            "is_fraud": fraud, "fraud_probability": round(prob, 4),
            "risk_level": risk, "risk_score": risk_score(prob),
            "explanation": build_explanation(fraud, prob, txn),
            "risk_factors": build_risk_factors(txn, prob), "feedback": None,
        }
        prediction_history.append(record)
        results.append(record)
    fraud_count = sum(1 for r in results if r["is_fraud"])
    return {
        "total": len(results),
        "fraudulent": fraud_count,
        "legitimate": len(results) - fraud_count,
        "results": results,
    }

@app.get("/api/stats")
def stats(period: str = Query("all", enum=["all", "today", "hour"])):
    records = prediction_history
    now = datetime.utcnow()

    if period == "today":
        records = [r for r in prediction_history if datetime.fromisoformat(r["timestamp"]).date() == now.date()]
    elif period == "hour":
        cutoff = now - timedelta(hours=1)
        records = [r for r in prediction_history if datetime.fromisoformat(r["timestamp"]) >= cutoff]

    total      = len(records)
    fraudulent = sum(1 for r in records if r["is_fraud"])
    legitimate = total - fraudulent
    fraud_rate = round(fraudulent / total, 4) if total else 0.0

    amounts    = [r["amount"] for r in records]
    avg_amount = round(statistics.mean(amounts), 2) if amounts else 0
    max_amount = max(amounts) if amounts else 0

    fraud_amounts = [r["amount"] for r in records if r["is_fraud"]]
    avg_fraud_amount = round(statistics.mean(fraud_amounts), 2) if fraud_amounts else 0

    # Type breakdown
    type_counts = {}
    for r in records:
        t = r.get("type", "UNKNOWN")
        type_counts[t] = type_counts.get(t, 0) + 1

    # Risk distribution
    risk_dist = {"Low": 0, "Medium": 0, "High": 0}
    for r in records:
        risk_dist[r.get("risk_level", "Low")] = risk_dist.get(r.get("risk_level", "Low"), 0) + 1

    # Hourly trend (last 24 hours)
    hourly = {}
    for r in records:
        hour_key = datetime.fromisoformat(r["timestamp"]).strftime("%H:00")
        if hour_key not in hourly:
            hourly[hour_key] = {"total": 0, "fraud": 0}
        hourly[hour_key]["total"] += 1
        if r["is_fraud"]:
            hourly[hour_key]["fraud"] += 1

    return {
        "total_scored":      total,
        "fraudulent":        fraudulent,
        "legitimate":        legitimate,
        "fraud_rate":        fraud_rate,
        "avg_amount":        avg_amount,
        "max_amount":        max_amount,
        "avg_fraud_amount":  avg_fraud_amount,
        "type_breakdown":    type_counts,
        "risk_distribution": risk_dist,
        "hourly_trend":      hourly,
        "recent":            prediction_history[-20:],
        "period":            period,
        "unresolved_alerts": sum(1 for a in alerts if not a["resolved"]),
    }

@app.get("/api/transactions")
def get_transactions(
    limit: int = Query(50, le=200),
    offset: int = 0,
    fraud_only: bool = False,
    min_amount: Optional[float] = None,
    max_amount: Optional[float] = None,
    risk_level: Optional[str] = None,
):
    records = prediction_history
    if fraud_only:
        records = [r for r in records if r["is_fraud"]]
    if min_amount is not None:
        records = [r for r in records if r["amount"] >= min_amount]
    if max_amount is not None:
        records = [r for r in records if r["amount"] <= max_amount]
    if risk_level:
        records = [r for r in records if r.get("risk_level") == risk_level]
    total = len(records)
    paginated = list(reversed(records))[offset:offset+limit]
    return {"total": total, "limit": limit, "offset": offset, "transactions": paginated}

@app.get("/api/transactions/{txn_id}")
def get_transaction(txn_id: str):
    for r in prediction_history:
        if r["id"] == txn_id:
            return r
    raise HTTPException(status_code=404, detail="Transaction not found")

@app.post("/api/feedback")
def submit_feedback(req: FeedbackRequest):
    for r in prediction_history:
        if r["id"] == req.transaction_id:
            r["feedback"] = {
                "actual_fraud": req.actual_fraud,
                "notes": req.notes,
                "submitted_at": datetime.utcnow().isoformat(),
            }
            return {"success": True, "message": "Feedback recorded"}
    raise HTTPException(status_code=404, detail="Transaction not found")

@app.get("/api/alerts")
def get_alerts(resolved: Optional[bool] = None):
    result = alerts
    if resolved is not None:
        result = [a for a in alerts if a["resolved"] == resolved]
    return {"total": len(result), "alerts": list(reversed(result))}

@app.post("/api/alerts/{alert_id}/resolve")
def resolve_alert(alert_id: str):
    for a in alerts:
        if a["id"] == alert_id:
            a["resolved"] = True
            a["resolved_at"] = datetime.utcnow().isoformat()
            return {"success": True}
    raise HTTPException(status_code=404, detail="Alert not found")

@app.delete("/api/transactions/clear")
def clear_history():
    prediction_history.clear()
    alerts.clear()
    return {"success": True, "message": "History cleared"}

@app.get("/api/fraud-insights")
def fraud_insights():
    gemini_key = os.environ.get("GEMINI_API_KEY")
    if gemini_key:
        try:
            import requests
            url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-pro:generateContent"
            payload = {"contents": [{"parts": [{"text": "Give a 2-3 sentence overview of the most common financial fraud trends in 2024-2025, suitable for a fraud detection dashboard."}]}]}
            resp = requests.post(url, json=payload, params={"key": gemini_key}, timeout=8)
            resp.raise_for_status()
            text = resp.json().get("candidates", [{}])[0].get("content", {}).get("parts", [{}])[0].get("text", "")
            return {"insights": FRAUD_INSIGHTS, "gemini_summary": text}
        except Exception:
            pass
    return {"insights": FRAUD_INSIGHTS, "gemini_summary": None}

@app.get("/api/model/info")
def model_info():
    return {
        "model_type": type(model).__name__,
        "features": feature_names,
        "feature_count": len(feature_names),
        "encoders": list(encoders.keys()),
        "version": "3.0",
    }