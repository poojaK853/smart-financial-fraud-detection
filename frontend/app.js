const API = "http://127.0.0.1:8000";
let currentTxnId = null;
let allTransactionsOffset = 0;
const TXN_PAGE_SIZE = 20;

// ── Clock ──────────────────────────────────────
function updateClock() {
  const now = new Date();
  const t = document.getElementById("sys-time");
  const d = document.getElementById("sys-date");
  if (t) t.textContent = now.toLocaleTimeString("en-US", { hour12: false });
  if (d) d.textContent = now.toLocaleDateString("en-US", { weekday:"short", month:"short", day:"numeric", year:"numeric" });
}
updateClock(); setInterval(updateClock, 1000);

// ── Navigation ─────────────────────────────────
const pageTitles = {
  analyze:"Transaction Analysis", dashboard:"Analytics Dashboard",
  transactions:"Transaction History", alerts:"Threat Alerts",
  bulk:"Bulk Analysis", intel:"Fraud Intelligence", model:"Model Info",
};
document.querySelectorAll(".nav-item").forEach(item => {
  item.addEventListener("click", e => {
    e.preventDefault();
    const page = item.dataset.page;
    document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));
    item.classList.add("active");
    document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
    document.getElementById(`page-${page}`).classList.add("active");
    document.getElementById("page-title").textContent = pageTitles[page] || "";
    if (page === "dashboard")     { if (!pieChart) initCharts(); refreshStats(); }
    if (page === "transactions")  { allTransactionsOffset = 0; loadAllTransactions(); }
    if (page === "alerts")        loadAlerts();
    if (page === "intel")         loadInsights();
    if (page === "model")         loadModelInfo();
  });
});

// ── Tab Switch ──────────────────────────────────
function switchTab(tab, btn) {
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  document.getElementById("tab-basic").style.display    = tab === "basic"    ? "" : "none";
  document.getElementById("tab-advanced").style.display = tab === "advanced" ? "" : "none";
}

// ── Quick Fill ──────────────────────────────────
function fillExample(type) {
  const now = new Date().toISOString().slice(0,16);
  if (type === "fraud1") {
    setF("f-amount","181"); setF("f-type","TRANSFER"); setF("f-payment","bank_transfer");
    setF("f-time", now); setF("f-location","Lagos"); setF("f-country","NG");
    setF("f-age","23"); setF("f-device","mobile"); setF("f-step","1");
    setF("f-oldbalOrg","181"); setF("f-newbalOrg","0");
    setF("f-oldbalDest","0"); setF("f-newbalDest","0");
    document.getElementById("f-flagged").checked = false;
    document.getElementById("f-merchant").value = "wire";
  } else if (type === "fraud2") {
    setF("f-amount","229133.94"); setF("f-type","CASH_OUT"); setF("f-payment","cash");
    setF("f-time", now); setF("f-location","Unknown"); setF("f-country","NG");
    setF("f-age","19"); setF("f-device","pos_terminal"); setF("f-step","743");
    setF("f-oldbalOrg","229133.94"); setF("f-newbalOrg","0");
    setF("f-oldbalDest","0"); setF("f-newbalDest","0");
    document.getElementById("f-flagged").checked = true;
    document.getElementById("f-merchant").value = "atm";
  } else if (type === "legit1") {
    setF("f-amount","9839.64"); setF("f-type","PAYMENT"); setF("f-payment","digital_wallet");
    setF("f-time", now); setF("f-location","New York"); setF("f-country","US");
    setF("f-age","34"); setF("f-device","desktop"); setF("f-step","10");
    setF("f-oldbalOrg","170136"); setF("f-newbalOrg","160296.36");
    setF("f-oldbalDest","0"); setF("f-newbalDest","0");
    document.getElementById("f-flagged").checked = false;
    document.getElementById("f-merchant").value = "retail";
  } else if (type === "legit2") {
    setF("f-amount","149.62"); setF("f-type","PAYMENT"); setF("f-payment","credit_card");
    setF("f-time", now); setF("f-location","London"); setF("f-country","GB");
    setF("f-age","45"); setF("f-device","desktop"); setF("f-step","5");
    setF("f-oldbalOrg","5000"); setF("f-newbalOrg","4850.38");
    setF("f-oldbalDest","1200"); setF("f-newbalDest","1349.62");
    document.getElementById("f-flagged").checked = false;
    document.getElementById("f-merchant").value = "food";
  }
  // Auto-navigate to analyze page
  document.querySelector('[data-page="analyze"]').click();
}

function setF(id, val) {
  const el = document.getElementById(id);
  if (!el) return;
  if (el.tagName === "SELECT") {
    for (let o of el.options) { if (o.value === val) { el.value = val; break; } }
  } else { el.value = val; }
}

// ── Charts ──────────────────────────────────────
let pieChart=null, trendChart=null, riskChart=null, typeChart=null;

function initCharts() {
  Chart.defaults.font.family = "'DM Sans', sans-serif";
  Chart.defaults.color = "#4a6180";

  const pieCtx   = document.getElementById("pieChart")?.getContext("2d");
  const trendCtx = document.getElementById("trendChart")?.getContext("2d");
  const riskCtx  = document.getElementById("riskChart")?.getContext("2d");
  const typeCtx  = document.getElementById("typeChart")?.getContext("2d");

  if (pieCtx) {
    if (pieChart) pieChart.destroy();
    pieChart = new Chart(pieCtx, {
      type: "doughnut",
      data: { labels:["Fraudulent","Legitimate"], datasets:[{ data:[0,1], backgroundColor:["rgba(244,63,94,0.8)","rgba(16,185,129,0.8)"], borderColor:["#f43f5e","#10b981"], borderWidth:1.5, hoverOffset:8 }] },
      options: { responsive:true, cutout:"74%", plugins:{ legend:{ position:"bottom", labels:{ padding:18, font:{size:11}, color:"#8fa4c0", boxWidth:12, boxHeight:12 }}, tooltip:tooltipOpts() } },
    });
  }
  if (trendCtx) {
    if (trendChart) trendChart.destroy();
    trendChart = new Chart(trendCtx, {
      type:"line",
      data:{ labels:[], datasets:[{ label:"Fraud Probability", data:[], borderColor:"#3b82f6", backgroundColor:"rgba(59,130,246,0.07)", tension:0.4, fill:true, pointRadius:4, pointBackgroundColor:"#3b82f6", pointBorderColor:"#0a0e17", pointBorderWidth:2, borderWidth:2 }] },
      options:{ responsive:true, animation:{duration:400}, scales:{ y:{min:0,max:1,ticks:{color:"#4a6180",font:{size:10},callback:v=>(v*100).toFixed(0)+"%"},grid:{color:"rgba(30,45,69,0.8)"},border:{color:"#1e2d45"}}, x:{ticks:{color:"#4a6180",font:{size:10}},grid:{color:"rgba(30,45,69,0.5)"},border:{color:"#1e2d45"}} }, plugins:{ legend:{display:false}, tooltip:{ ...tooltipOpts(), callbacks:{ label: ctx=>` ${(ctx.raw*100).toFixed(1)}%` } } } },
    });
  }
  if (riskCtx) {
    if (riskChart) riskChart.destroy();
    riskChart = new Chart(riskCtx, {
      type:"bar",
      data:{ labels:["Low","Medium","High"], datasets:[{ data:[0,0,0], backgroundColor:["rgba(16,185,129,0.7)","rgba(245,158,11,0.7)","rgba(244,63,94,0.7)"], borderColor:["#10b981","#f59e0b","#f43f5e"], borderWidth:1.5, borderRadius:5 }] },
      options:{ responsive:true, plugins:{ legend:{display:false}, tooltip:tooltipOpts() }, scales:{ y:{ticks:{color:"#4a6180",font:{size:10}},grid:{color:"rgba(30,45,69,0.8)"},border:{color:"#1e2d45"}}, x:{ticks:{color:"#4a6180",font:{size:10}},grid:{display:false},border:{color:"#1e2d45"}} } },
    });
  }
  if (typeCtx) {
    if (typeChart) typeChart.destroy();
    typeChart = new Chart(typeCtx, {
      type:"bar",
      data:{ labels:[], datasets:[{ label:"Transactions", data:[], backgroundColor:"rgba(59,130,246,0.65)", borderColor:"#3b82f6", borderWidth:1.5, borderRadius:4 }] },
      options:{ responsive:true, indexAxis:"y", plugins:{ legend:{display:false}, tooltip:tooltipOpts() }, scales:{ x:{ticks:{color:"#4a6180",font:{size:10}},grid:{color:"rgba(30,45,69,0.6)"},border:{color:"#1e2d45"}}, y:{ticks:{color:"#8fa4c0",font:{size:11}},grid:{display:false},border:{color:"#1e2d45"}} } },
    });
  }
}

function tooltipOpts() {
  return { backgroundColor:"#0f1520", borderColor:"#1e2d45", borderWidth:1, titleColor:"#e2eaf6", bodyColor:"#8fa4c0", padding:10 };
}

// ── Stats ───────────────────────────────────────
async function refreshStats() {
  try {
    const res = await fetch(`${API}/api/stats`);
    if (!res.ok) return;
    const d = await res.json();
    setEl("ts-total", d.total_scored);
    setEl("ts-fraud", d.fraudulent);
    setEl("ts-legit", d.legitimate);
    setEl("ts-rate",  (d.fraud_rate*100).toFixed(1)+"%");
    setEl("kpi-total", d.total_scored);
    setEl("kpi-fraud", d.fraudulent);
    setEl("kpi-legit", d.legitimate);
    setEl("kpi-rate",  (d.fraud_rate*100).toFixed(1)+"%");
    setEl("kpi-avg-amount", "$"+(d.avg_amount||0).toLocaleString("en-US",{maximumFractionDigits:0}));
    setEl("kpi-alerts", d.unresolved_alerts||0);
    updateTable(d.recent||[]);
    setEl("history-count", `${d.total_scored} record${d.total_scored!==1?"s":""}`);

    // Alert badge
    const badge = document.getElementById("nav-alert-count");
    if (badge) {
      const n = d.unresolved_alerts||0;
      badge.textContent = n;
      badge.style.display = n > 0 ? "" : "none";
    }

    if (!pieChart) initCharts();
    // Pie
    if (pieChart) {
      pieChart.data.datasets[0].data = [d.fraudulent||0, d.legitimate||1];
      pieChart.update();
      setEl("donut-pct", d.total_scored > 0 ? (d.fraud_rate*100).toFixed(1)+"%" : "—");
    }
    // Trend
    if (trendChart) {
      const recent = d.recent||[];
      trendChart.data.labels = recent.map((_,i)=>`T${i+1}`);
      trendChart.data.datasets[0].data = recent.map(r=>r.fraud_probability);
      trendChart.update();
    }
    // Risk dist
    if (riskChart && d.risk_distribution) {
      riskChart.data.datasets[0].data = [d.risk_distribution.Low||0, d.risk_distribution.Medium||0, d.risk_distribution.High||0];
      riskChart.update();
    }
    // Type breakdown
    if (typeChart && d.type_breakdown) {
      const entries = Object.entries(d.type_breakdown).sort((a,b)=>b[1]-a[1]);
      typeChart.data.labels   = entries.map(e=>e[0]);
      typeChart.data.datasets[0].data = entries.map(e=>e[1]);
      typeChart.update();
    }
  } catch(err){ console.warn("Stats error:", err); }
}

function setEl(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

// ── History Table ───────────────────────────────
let allTableData = [];

function updateTable(recent) {
  allTableData = [...recent].reverse();
  renderFilteredTable();
}

function filterTable() {
  renderFilteredTable();
}

function renderFilteredTable() {
  const tbody    = document.getElementById("txn-tbody");
  const riskF    = document.getElementById("filter-risk")?.value;
  const statusF  = document.getElementById("filter-status")?.value;
  if (!tbody) return;
  let rows = allTableData;
  if (riskF)   rows = rows.filter(r => r.risk_level === riskF);
  if (statusF === "fraud") rows = rows.filter(r => r.is_fraud);
  if (statusF === "legit") rows = rows.filter(r => !r.is_fraud);
  if (!rows.length) { tbody.innerHTML = `<tr class="empty-row"><td colspan="9">No matching transactions.</td></tr>`; return; }
  tbody.innerHTML = "";
  rows.forEach((r, i) => {
    const ts = new Date(r.timestamp).toLocaleString("en-US",{ month:"short", day:"numeric", hour:"2-digit", minute:"2-digit" });
    const riskClass = (r.risk_level||"Low").toLowerCase();
    const row = document.createElement("tr");
    row.innerHTML = `
      <td><span style="color:var(--accent);font-size:0.72rem">#${r.id||"—"}</span></td>
      <td>${ts}</td>
      <td><span style="font-size:0.7rem;padding:2px 6px;border-radius:3px;background:var(--surface3);color:var(--text-2)">${r.type||"—"}</span></td>
      <td>$${Number(r.amount).toLocaleString("en-US",{minimumFractionDigits:2})}</td>
      <td>${r.location||"—"}</td>
      <td>${(r.fraud_probability*100).toFixed(1)}%</td>
      <td><span class="risk-chip ${riskClass}">${r.risk_level||"—"}</span></td>
      <td><span class="status-pill ${r.is_fraud?"fraud":"legit"}">${r.is_fraud?"Fraudulent":"Legitimate"}</span></td>
      <td><button class="action-btn" onclick='showDetailModal(${JSON.stringify(r)})'>Details</button></td>
    `;
    tbody.appendChild(row);
  });
}

// ── All Transactions Page ──────────────────────
async function loadAllTransactions() {
  try {
    const riskF  = document.getElementById("txn-filter-risk")?.value;
    const fraudF = document.getElementById("txn-fraud-only")?.checked;
    let url = `${API}/api/transactions?limit=${TXN_PAGE_SIZE}&offset=${allTransactionsOffset}`;
    if (riskF)  url += `&risk_level=${riskF}`;
    if (fraudF) url += `&fraud_only=true`;
    const res = await fetch(url);
    if (!res.ok) return;
    const d = await res.json();
    setEl("all-txn-count", `${d.total} records`);
    const tbody = document.getElementById("all-txn-tbody");
    if (!tbody) return;
    if (!d.transactions.length) { tbody.innerHTML = `<tr class="empty-row"><td colspan="11">No transactions found.</td></tr>`; return; }
    tbody.innerHTML = "";
    d.transactions.forEach(r => {
      const ts = new Date(r.timestamp).toLocaleString("en-US",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});
      const rc = (r.risk_level||"Low").toLowerCase();
      const fbIcon = r.feedback ? (r.feedback.actual_fraud === r.is_fraud ? "✓" : "✗") : "—";
      const row = document.createElement("tr");
      row.innerHTML = `
        <td><span style="color:var(--accent);font-size:0.72rem">#${r.id||"—"}</span></td>
        <td>${ts}</td>
        <td><span style="font-size:0.7rem;padding:2px 6px;border-radius:3px;background:var(--surface3);color:var(--text-2)">${r.type||"—"}</span></td>
        <td>$${Number(r.amount).toLocaleString("en-US",{minimumFractionDigits:2})}</td>
        <td>${r.location||"—"}</td>
        <td>${r.user_age||"—"}</td>
        <td>${r.device_type||"—"}</td>
        <td>${(r.fraud_probability*100).toFixed(1)}%</td>
        <td><span class="risk-chip ${rc}">${r.risk_level||"—"}</span></td>
        <td><span class="status-pill ${r.is_fraud?"fraud":"legit"}">${r.is_fraud?"Fraudulent":"Legitimate"}</span></td>
        <td style="color:var(--text-3)">${fbIcon}</td>
      `;
      tbody.appendChild(row);
    });
    // Pagination
    renderPagination(d.total, allTransactionsOffset, "txn-pagination", (off) => {
      allTransactionsOffset = off; loadAllTransactions();
    });
  } catch(err){ console.warn("Load transactions error:", err); }
}

function renderPagination(total, current, containerId, callback) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const pages = Math.ceil(total / TXN_PAGE_SIZE);
  const currentPage = Math.floor(current / TXN_PAGE_SIZE);
  container.innerHTML = "";
  for (let i=0; i<pages; i++) {
    const btn = document.createElement("button");
    btn.className = "page-btn" + (i === currentPage ? " active" : "");
    btn.textContent = i + 1;
    btn.onclick = () => callback(i * TXN_PAGE_SIZE);
    container.appendChild(btn);
  }
}

// ── Alerts ──────────────────────────────────────
async function loadAlerts() {
  try {
    const res = await fetch(`${API}/api/alerts`);
    if (!res.ok) return;
    const d = await res.json();
    const list = document.getElementById("alerts-list");
    if (!list) return;
    if (!d.alerts.length) { list.innerHTML = `<div class="empty-state">No alerts. All systems normal.</div>`; return; }
    list.innerHTML = "";
    d.alerts.forEach(a => {
      const ts = new Date(a.timestamp).toLocaleString("en-US",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});
      const item = document.createElement("div");
      item.className = `alert-item ${a.severity}` + (a.resolved ? " resolved" : "");
      item.innerHTML = `
        <span class="alert-sev">${a.severity}</span>
        <div style="flex:1">
          <div class="alert-msg">${a.message}</div>
          <div class="alert-time">${ts}${a.resolved ? " · Resolved" : ""}</div>
        </div>
        ${!a.resolved ? `<button class="alert-resolve" onclick="resolveAlert('${a.id}')">Resolve</button>` : ""}
      `;
      list.appendChild(item);
    });
  } catch(err){ console.warn("Alerts error:", err); }
}

async function resolveAlert(id) {
  try {
    await fetch(`${API}/api/alerts/${id}/resolve`, { method:"POST" });
    loadAlerts();
    refreshStats();
  } catch(err){}
}

// ── Bulk Analysis ───────────────────────────────
function fillBulkExample() {
  const example = [
    {"amount":181,"type":"TRANSFER","oldbalanceOrg":181,"newbalanceOrig":0,"oldbalanceDest":0,"newbalanceDest":0},
    {"amount":229133.94,"type":"CASH_OUT","oldbalanceOrg":229133.94,"newbalanceOrig":0,"oldbalanceDest":0,"newbalanceDest":0,"isFlaggedFraud":1},
    {"amount":9839.64,"type":"PAYMENT","oldbalanceOrg":170136,"newbalanceOrig":160296.36,"oldbalanceDest":0,"newbalanceDest":0},
    {"amount":149.62,"type":"PAYMENT","oldbalanceOrg":5000,"newbalanceOrig":4850.38,"oldbalanceDest":1200,"newbalanceDest":1349.62},
    {"amount":50000,"type":"TRANSFER","oldbalanceOrg":50000,"newbalanceOrig":0,"oldbalanceDest":0,"newbalanceDest":0}
  ];
  document.getElementById("bulk-input").value = JSON.stringify(example, null, 2);
}

async function runBulkAnalysis() {
  const btn   = document.getElementById("bulk-btn");
  const label = document.getElementById("bulk-btn-label");
  const input = document.getElementById("bulk-input").value.trim();
  if (!input) { alert("Please enter JSON data."); return; }
  let transactions;
  try { transactions = JSON.parse(input); }
  catch(e) { alert("Invalid JSON: " + e.message); return; }
  if (!Array.isArray(transactions)) { alert("Input must be a JSON array."); return; }
  btn.disabled = true; label.textContent = "Analyzing...";
  try {
    const res = await fetch(`${API}/api/predict/bulk`, {
      method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({ transactions }),
    });
    if (!res.ok) { const e=await res.json(); throw new Error(e.detail||"Bulk error"); }
    const d = await res.json();
    document.getElementById("bulk-results").style.display = "block";
    document.getElementById("bulk-summary").innerHTML = `
      <div class="bs-item"><div class="bs-val">${d.total}</div><div class="bs-lbl">Total</div></div>
      <div class="bs-item"><div class="bs-val" style="color:var(--danger)">${d.fraudulent}</div><div class="bs-lbl">Fraudulent</div></div>
      <div class="bs-item"><div class="bs-val" style="color:var(--success)">${d.legitimate}</div><div class="bs-lbl">Legitimate</div></div>
      <div class="bs-item"><div class="bs-val" style="color:var(--warning)">${d.total>0?(d.fraudulent/d.total*100).toFixed(1):0}%</div><div class="bs-lbl">Fraud Rate</div></div>
    `;
    const tbody = document.getElementById("bulk-tbody");
    tbody.innerHTML = "";
    d.results.forEach(r => {
      const rc = (r.risk_level||"Low").toLowerCase();
      const row = document.createElement("tr");
      row.innerHTML = `
        <td><span style="color:var(--accent)">#${r.id}</span></td>
        <td>$${Number(r.amount).toLocaleString("en-US",{minimumFractionDigits:2})}</td>
        <td>${r.type||"—"}</td>
        <td>${(r.fraud_probability*100).toFixed(1)}%</td>
        <td><span class="risk-chip ${rc}">${r.risk_level}</span></td>
        <td><span class="status-pill ${r.is_fraud?"fraud":"legit"}">${r.is_fraud?"Fraudulent":"Legitimate"}</span></td>
      `;
      tbody.appendChild(row);
    });
    refreshStats();
  } catch(err){ alert("Error: "+err.message); }
  finally { btn.disabled=false; label.textContent="Run Bulk Analysis"; }
}

// ── Insights ────────────────────────────────────
let insightsLoaded = false;
async function loadInsights() {
  if (insightsLoaded) return;
  try {
    const res = await fetch(`${API}/api/fraud-insights`);
    if (!res.ok) return;
    const data = await res.json();
    if (data.gemini_summary) {
      const card = document.getElementById("gemini-card");
      document.getElementById("gemini-text").textContent = data.gemini_summary;
      if (card) card.style.display = "block";
    }
    const grid = document.getElementById("intel-grid");
    if (!grid) return;
    grid.innerHTML = "";
    const icons = { "Large Transfers":"💸","Balance Draining":"🪣","Cash-Out Fraud":"🏧","Identity Theft":"🪪","Phishing":"🎣","Account Takeover":"🔐","Synthetic Identity":"👤","Money Laundering":"🏦" };
    (data.insights||[]).forEach((item,i) => {
      const card = document.createElement("div");
      card.className = "intel-card";
      card.style.animationDelay = `${i*0.06}s`;
      card.style.animation = "fadeSlide 0.4s ease both";
      card.innerHTML = `
        <span class="intel-icon">${icons[item.type]||"⚠️"}</span>
        <span class="intel-sev ${item.severity}">${item.severity}</span>
        <div class="intel-type">Fraud Pattern</div>
        <h3>${item.type}</h3>
        <p>${item.description}</p>
        <div class="intel-tip">${item.prevention}</div>
      `;
      grid.appendChild(card);
    });
    insightsLoaded = true;
  } catch(err){ console.warn("Insights error:", err); }
}

// ── Model Info ──────────────────────────────────
async function loadModelInfo() {
  try {
    const [mRes, hRes] = await Promise.all([
      fetch(`${API}/api/model/info`),
      fetch(`${API}/api/health`),
    ]);
    if (mRes.ok) {
      const m = await mRes.json();
      const el = document.getElementById("model-info-content");
      if (el) el.innerHTML = [
        ["Model Type", m.model_type],
        ["Feature Count", m.feature_count],
        ["Encoders", m.encoders?.join(", ")||"—"],
        ["Version", m.version],
      ].map(([k,v])=>`<div class="mi-row"><span class="mi-key">${k}</span><span class="mi-val">${v}</span></div>`).join("");
      const fl = document.getElementById("feature-list");
      if (fl) fl.innerHTML = (m.features||[]).map(f=>`<span class="ft">${f}</span>`).join("");
    }
    if (hRes.ok) {
      const h = await hRes.json();
      const el = document.getElementById("health-content");
      if (el) el.innerHTML = [
        ["Status",        `<span class="mi-val ok">${h.status}</span>`],
        ["Model Loaded",  `<span class="mi-val ok">${h.model_loaded?"Yes":"No"}</span>`],
        ["Features",      h.features],
        ["Predictions",   h.predictions_made],
      ].map(([k,v])=>`<div class="mi-row"><span class="mi-key">${k}</span>${typeof v==="string"&&v.startsWith("<")?v:`<span class="mi-val">${v}</span>`}</div>`).join("");
    }
  } catch(err){ console.warn("Model info error:", err); }
}

// ── Gauge ────────────────────────────────────────
function setGauge(pct) {
  const arc   = document.getElementById("gauge-arc");
  const pctEl = document.getElementById("gauge-pct");
  if (!arc||!pctEl) return;
  const offset = 251.2 - (pct/100)*251.2;
  let color = "#10b981";
  if (pct>=65) color="#f43f5e"; else if (pct>=35) color="#f59e0b";
  arc.style.stroke = color;
  pctEl.style.color = color;
  setTimeout(()=>{ arc.style.strokeDashoffset=offset; pctEl.textContent=pct+"%"; }, 30);
}

// ── Form Submit ──────────────────────────────────
document.getElementById("txn-form").addEventListener("submit", async e => {
  e.preventDefault();
  const btn       = document.getElementById("submit-btn");
  const btnLabel  = document.getElementById("btn-label");
  const btnArrow  = document.getElementById("btn-arrow");
  const btnLoader = document.getElementById("btn-loader");
  btn.disabled=true; btnLabel.textContent="Analyzing";
  btnArrow.style.display="none"; btnLoader.style.display="flex";

  const fd = new FormData(e.target);
  const payload = {
    amount:           parseFloat(fd.get("amount")),
    transaction_time: fd.get("transaction_time")||null,
    location:         fd.get("location")||null,
    payment_method:   fd.get("payment_method")||null,
    user_age:         fd.get("user_age") ? parseInt(fd.get("user_age")) : null,
    user_country:     fd.get("user_country")||null,
    device_type:      fd.get("device_type")||null,
    type:             fd.get("type")||null,
    step:             fd.get("step") ? parseInt(fd.get("step")) : 1,
    oldbalanceOrg:    parseFloat(fd.get("oldbalanceOrg"))||0,
    newbalanceOrig:   parseFloat(fd.get("newbalanceOrig"))||0,
    oldbalanceDest:   parseFloat(fd.get("oldbalanceDest"))||0,
    newbalanceDest:   parseFloat(fd.get("newbalanceDest"))||0,
    isFlaggedFraud:   fd.get("isFlaggedFraud") ? 1 : 0,
    merchant_category: fd.get("merchant_category")||null,
    transaction_note: fd.get("transaction_note")||null,
  };

  try {
    const res = await fetch(`${API}/api/predict`, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload) });
    if (!res.ok) { const err=await res.json().catch(()=>({})); throw new Error(err.detail||`Server error ${res.status}`); }
    const result = await res.json();
    currentTxnId = result.transaction_id;
    showResult(result);
    refreshStats();
  } catch(err){ showError(err.message); }
  finally {
    btn.disabled=false; btnLabel.textContent="Run Analysis";
    btnArrow.style.display=""; btnLoader.style.display="none";
  }
});

function showResult(result) {
  document.getElementById("result-idle").style.display  = "none";
  document.getElementById("result-error").style.display = "none";
  document.getElementById("fb-thanks").style.display    = "none";
  const dataEl = document.getElementById("result-data");
  dataEl.style.display = "block";
  dataEl.style.animation = "fadeSlide 0.35s ease both";

  // TXN ID badge
  const badge = document.getElementById("result-txn-id");
  if (badge) { badge.textContent = `#${result.transaction_id}`; badge.style.display=""; }

  const pct = Math.round(result.fraud_probability*100);
  setGauge(pct);

  const box = document.getElementById("verdict-box");
  box.className = "verdict " + (result.is_fraud ? "fraud" : "legit");
  document.getElementById("verdict-icon").textContent  = result.is_fraud ? "⚠️" : "✅";
  document.getElementById("verdict-title").textContent = result.is_fraud ? "Fraudulent Transaction" : "Legitimate Transaction";
  document.getElementById("verdict-desc").textContent  = result.is_fraud ? "Immediate review recommended." : "No significant fraud indicators detected.";

  const chip = document.getElementById("risk-chip");
  chip.className   = "risk-chip "+(result.risk_level||"Low").toLowerCase();
  chip.textContent = result.risk_level;

  // Risk factors
  const rfList = document.getElementById("risk-factors-list");
  if (rfList && result.risk_factors) {
    rfList.innerHTML = result.risk_factors.map(f=>`
      <div class="rf-item">
        <span class="rf-weight ${f.weight}">${f.weight}</span>
        <span class="rf-factor">${f.factor}</span>
        <span class="rf-detail">${f.detail}</span>
      </div>
    `).join("");
  }

  document.getElementById("expl-text").textContent = result.explanation;
}

function showError(message) {
  document.getElementById("result-idle").style.display  = "none";
  document.getElementById("result-data").style.display  = "none";
  document.getElementById("result-error").style.display = "flex";
  document.getElementById("error-msg").textContent = message;
}

// ── Feedback ─────────────────────────────────────
async function submitFeedback(isCorrect) {
  if (!currentTxnId) return;
  try {
    const result = document.getElementById("verdict-title").textContent;
    const isFraud = result.includes("Fraudulent");
    const actualFraud = isCorrect ? isFraud : !isFraud;
    await fetch(`${API}/api/feedback`, {
      method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({ transaction_id: currentTxnId, actual_fraud: actualFraud }),
    });
    document.getElementById("fb-thanks").style.display = "";
  } catch(err){}
}

// ── Clear History ────────────────────────────────
async function clearHistory() {
  if (!confirm("Clear all transaction history and alerts?")) return;
  try {
    await fetch(`${API}/api/transactions/clear`, { method:"DELETE" });
    allTableData = [];
    renderFilteredTable();
    refreshStats();
    document.getElementById("result-idle").style.display  = "";
    document.getElementById("result-data").style.display  = "none";
    document.getElementById("result-error").style.display = "none";
  } catch(err){}
}

// ── Detail Modal ──────────────────────────────────
function showDetailModal(r) {
  const existing = document.getElementById("detail-modal");
  if (existing) existing.remove();
  const modal = document.createElement("div");
  modal.id = "detail-modal";
  modal.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,0.7);z-index:1000;display:flex;align-items:center;justify-content:center;padding:20px";
  modal.innerHTML = `
    <div style="background:var(--surface);border:1px solid var(--border);border-radius:14px;padding:24px;max-width:500px;width:100%;max-height:80vh;overflow-y:auto;animation:fadeSlide 0.2s ease both">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px">
        <div style="font-family:var(--font-disp);font-size:1rem;font-weight:700">Transaction #${r.id}</div>
        <button onclick="document.getElementById('detail-modal').remove()" style="background:none;border:none;color:var(--text-3);font-size:1.2rem;cursor:pointer">✕</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:0">
        ${[
          ["Status",      `<span class="status-pill ${r.is_fraud?"fraud":"legit"}">${r.is_fraud?"Fraudulent":"Legitimate"}</span>`],
          ["Risk Level",  `<span class="risk-chip ${(r.risk_level||"Low").toLowerCase()}">${r.risk_level}</span>`],
          ["Probability", (r.fraud_probability*100).toFixed(2)+"%"],
          ["Amount",      "$"+Number(r.amount).toLocaleString("en-US",{minimumFractionDigits:2})],
          ["Type",        r.type||"—"],
          ["Location",    r.location||"—"],
          ["Device",      r.device_type||"—"],
          ["User Age",    r.user_age||"—"],
          ["Timestamp",   new Date(r.timestamp).toLocaleString()],
        ].map(([k,v])=>`<div class="mi-row"><span class="mi-key">${k}</span>${v.toString().startsWith("<")?v:`<span class="mi-val">${v}</span>`}</div>`).join("")}
      </div>
      ${r.risk_factors?.length ? `
        <div style="margin-top:16px;font-size:0.7rem;font-weight:600;letter-spacing:0.1em;color:var(--text-3);text-transform:uppercase;margin-bottom:8px">Risk Factors</div>
        ${r.risk_factors.map(f=>`<div class="rf-item"><span class="rf-weight ${f.weight}">${f.weight}</span><span class="rf-factor">${f.factor}</span><span class="rf-detail">${f.detail}</span></div>`).join("")}
      ` : ""}
      <div style="margin-top:16px;background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:12px;font-size:0.82rem;color:var(--text-3);line-height:1.6">${r.explanation}</div>
    </div>
  `;
  modal.addEventListener("click", e => { if(e.target===modal) modal.remove(); });
  document.body.appendChild(modal);
}

// ── Boot ─────────────────────────────────────────
initCharts();
refreshStats();
setInterval(refreshStats, 15000);