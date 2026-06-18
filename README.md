# 🅿 ParkOS — AI Smart Parking System

A complete, production-quality full-stack parking management system.
**No hardware. No threading. Fully simulated. Fully functional.**

---

## ⚡ Quick Start

```bash
# 1. Unzip and enter
unzip parkos_complete.zip && cd parkos

# 2. Install dependencies
pip install -r requirements.txt

# 3. Run
python app.py

# 4. Open browser
#    Landing Page  →  http://localhost:5000/
#    Dashboard     →  http://localhost:5000/dashboard
```

---

## 📁 Project Structure

```
parkos/
├── app.py                    ← Flask server · SQLite · ML model
├── model.pkl                 ← Saved Decision Tree (auto-created)
├── parkos.db                 ← SQLite database (auto-created)
├── requirements.txt
├── README.md
├── templates/
│   ├── landing.html          ← Full marketing landing page
│   └── dashboard.html        ← Three-panel SaaS dashboard
└── static/
    ├── css/
    │   ├── style.css         ← Dashboard styles (full-screen SaaS)
    │   └── landing.css       ← Landing page styles
    └── js/
        ├── dashboard.js      ← All dashboard logic (no threading)
        └── landing.js        ← Landing animations + live preview
```

---

## 🧠 Architecture

```
Browser (setInterval every 8–60s)
    │
    ├── GET /slots      → SQLite query → JSON
    ├── GET /predict    → model.pkl → prediction JSON
    ├── GET /history    → aggregated history JSON
    ├── POST /simulate  → time-curve logic → SQLite write → retrain
    ├── POST /update    → manual toggle → SQLite write → retrain
    └── POST /reserve   → slot reservation → SQLite write

NO THREADING. Simulation is 100% API-triggered.
The browser's setInterval() drives all auto-refresh.
```

---

## 🌐 API Reference

| Method | Endpoint      | Description                                  |
|--------|---------------|----------------------------------------------|
| GET    | `/`           | Landing page                                 |
| GET    | `/dashboard`  | Dashboard UI                                 |
| GET    | `/slots`      | All 12 slot statuses + zone summary          |
| POST   | `/simulate`   | Run one simulation step (time-curve logic)   |
| POST   | `/update`     | Manually set a slot to free/occupied         |
| POST   | `/reserve`    | Reserve a free slot by name + vehicle        |
| GET    | `/predict`    | ML prediction + 8-hour forecast              |
| GET    | `/history`    | Hourly / daily / heatmap aggregates          |

### POST /simulate
```
→ { "success": true, "changed": 3, "time": "14:32:01" }
```

### POST /update
```json
{ "slot_id": 5, "status": "free" }
→ { "success": true }
```

### POST /reserve
```json
{ "slot_id": 3, "name": "Rahul Sharma", "vehicle": "MH01AB1234" }
→ { "success": true }
```

### GET /predict (response shape)
```json
{
  "current": {
    "demand_level": "High",
    "occupancy_pct": 84,
    "confidence": 0.91,
    "hour": 14,
    "day": "Mon"
  },
  "forecast": [
    { "demand_level": "High", "occupancy_pct": 88, "hour": 15, "day": "Mon" },
    ...
  ]
}
```

---

## 🤖 ML Model

| Property       | Value                            |
|----------------|----------------------------------|
| Algorithm      | Decision Tree Classifier         |
| Max depth      | 6                                |
| Features       | `hour` (0–23), `day_of_week` (0–6) |
| Labels         | `Low` (<35%), `Medium` (35–70%), `High` (>70%) |
| Training data  | 30 days × 24 hours × 12 slots   |
| Re-trains      | On every `/simulate` and `/update` call |
| Persistence    | `model.pkl` — survives restarts  |

---

## 🔄 Simulation Logic

`/simulate` uses **time-of-day probability curves** — no random chaos:

| Period     | Weekday | Weekend |
|------------|---------|---------|
| 00–06h     | 10%     | 8%      |
| 06–09h     | 55%     | 25%     |
| 09–12h     | 80%     | 65%     |
| 12–15h     | 85%     | 80%     |
| 15–18h     | 92%     | 80%     |
| 18–21h     | 60%     | 50%     |
| 21–24h     | 20%     | 15%     |

Each step **drifts** occupied/free slots toward the target probability with small weighted random changes (not a hard snap) — creating realistic, gradual transitions.

---

## 🎨 UI Panels

### Overview
- 4 stat cards (total, free, occupied, occupancy %)
- Live donut gauge (SVG, animated)
- 12-bay slot grid (colour-coded, click-to-reserve/release)
- Zone A / Zone B summary with fill bars
- AI prediction panel (current demand + 5-step forecast)
- Hourly line chart + day-of-week bar chart
- 7×4 weekly heatmap

### Analytics
- 6 insight stat cards (avg, peak, low, peak hour, busiest/quietest day)
- Duplicate hourly + daily charts (independent Chart.js instances)
- Top-8 busiest hours horizontal bar chart
- Full heatmap

### Prediction
- Large demand block (Low / Medium / High)
- 8-hour rolling forecast list
- Reserved bay count + fill bar
- Complete model info (algorithm, features, labels, training data, no-threading note)

---

## 🗄 Database Schema

### `slots`
```sql
id INTEGER PRIMARY KEY, zone TEXT, status TEXT,
reserved_by TEXT, updated_at TEXT
```

### `history`
```sql
id AUTOINCREMENT, slot_id INTEGER, status TEXT,
hour INTEGER, day_of_week INTEGER,
total_occupied INTEGER, ts TEXT
```

### `bookings`
```sql
id AUTOINCREMENT, slot_id INTEGER, name TEXT,
vehicle TEXT, created_at TEXT
```

---

## 🚀 Future Scope

- Real IoT sensors (Raspberry Pi + MQTT → `/update`)
- Per-slot ML prediction
- Payment integration
- License plate OCR (OpenCV)
- Mobile app (Flutter / React Native)
- Cloud deploy (Render / Railway / AWS)
- Multi-floor / multi-zone expansion
