## Smart Financial Fraud / Crime Detection Web Application

This project is a full-stack web application for detecting fraudulent financial transactions using machine learning, built with **Python (FastAPI)** on the backend and a **responsive HTML/CSS/JavaScript** frontend.

The system lets users input transaction details, sends them to a trained ML model, and visualizes predictions and analytics in real time.

### 1. Project Structure

- **backend**
  - `train_model.py` – trains multiple classifiers on a financial transactions dataset, compares metrics (accuracy, precision, recall, F1), and saves the best model and metrics.
  - `main.py` – FastAPI application exposing REST endpoints for prediction, stats, and fraud information (optionally enriched via the Gemini API).
- **frontend**
  - `index.html` – main UI for entering transactions and showing analytics.
  - `styles.css` – modern, responsive styling.
  - `app.js` – calls backend APIs, updates charts and dashboards.
- **models**
  - Will contain `fraud_model.joblib` and `model_metrics.json` after training.
- **data**
  - You should place your training CSV file here as `transactions.csv` (or point to it via `FRAUD_DATA_PATH`).

### 2. Setup & Installation

1. Navigate to the project directory:

```bash
cd "c:\Users\Administrator\Downloads\smart finacial detection"
```

2. (Optional but recommended) Create a virtual environment:

```bash
python -m venv .venv
.venv\Scripts\activate
```

3. Install dependencies:

```bash
pip install -r requirements.txt
```

### 3. Prepare the Dataset

Use a financial transactions dataset with at least the following columns (you can add more; extra columns will be handled automatically if they are numeric or categorical):

- **amount** – transaction amount (float)
- **transaction_time** – time or timestamp (string, datetime, or numeric representation)
- **location** – e.g. city or region (categorical)
- **payment_method** – e.g. `credit_card`, `debit_card`, `bank_transfer`, `digital_wallet`, `cash`
- **user_age** – integer age of account holder
- **user_country** – country code or name
- **device_type** – e.g. `mobile`, `desktop`, `tablet`, `pos_terminal`
- **is_fraud** – target label (0 = legitimate, 1 = fraudulent)

Place the CSV in `data/transactions.csv`, or set an environment variable `FRAUD_DATA_PATH` to the correct file path before training.

### 4. Train the Machine Learning Model

Run the training script from the project root:

```bash
cd backend
python train_model.py
```

What it does:

- Loads the dataset.
- Cleans basic issues (duplicates, missing target).
- Builds a preprocessing pipeline with:
  - `StandardScaler` for numeric features.
  - `OneHotEncoder` for categorical features.
- Trains **Logistic Regression**, **Random Forest**, and **Gradient Boosting**.
- Evaluates using **accuracy, precision, recall, and F1-score**.
- Selects the model with the best F1-score.
- Saves the best pipeline to `models/fraud_model.joblib`.
- Saves metrics to `models/model_metrics.json`.

### 5. Run the Backend API (FastAPI)

From the `backend` folder:

```bash
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

Key endpoints:

- `GET /api/health` – health check.
- `POST /api/predict` – send a JSON body with transaction data and receive:
  - `is_fraud` (boolean),
  - `fraud_probability` (0–1),
  - `risk_level` (Low / Medium / High),
  - `explanation` text.
- `GET /api/stats` – aggregated stats and recent predictions for dashboards.
- `GET /api/fraud-insights` – description of financial crime types and prevention tips, optionally enriched with Gemini.

### 6. Run the Frontend

You can open the frontend directly or serve it with a simple HTTP server:

```bash
cd frontend
python -m http.server 5500
```

Then open `http://localhost:5500/index.html` in your browser.

The frontend expects the backend at `http://localhost:8000`. If you run the backend on a different host/port, update `API_BASE` in `frontend/app.js`.

### 7. Gemini API Integration (Optional)

The `/api/fraud-insights` endpoint can call the Gemini API for up-to-date fraud patterns.

1. Obtain a Gemini API key from Google.
2. Set the environment variable before starting the backend, for example:

```bash
set GEMINI_API_KEY=your_api_key_here
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

If the key is not set or the call fails, the endpoint falls back to static, well-defined fraud pattern information.

### 8. What You Get in the UI

- **Transaction form**: enter amount, time, location, payment method, user info, and device.
- **Prediction panel**: shows whether the transaction is **Fraudulent** or **Legitimate**, with probability, risk level, and explanation.
- **Analytics dashboard**:
  - Fraud vs non-fraud doughnut chart.
  - Fraud probability trend over recent scored transactions.
  - Key counts (total scored, fraudulent, legitimate, fraud rate).
- **Financial crimes section**: cards explaining types of financial crimes (credit card fraud, phishing, identity theft, money laundering) plus prevention tips, optionally enriched via Gemini.

### 9. Notes

- Prediction history and stats are maintained in memory while the backend is running. For production, you would typically persist transactions and predictions in a database.
- The model is generic and depends on the dataset you provide. For best results, use a realistic, labeled fraud dataset and potentially fine-tune model hyperparameters.

