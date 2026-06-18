"""
ParkOS — Smart Parking System
Flask backend | No threading | Controlled simulation
"""

from flask import Flask, jsonify, request, render_template
import sqlite3, json, random, pickle, os
from datetime import datetime, timedelta
from sklearn.tree import DecisionTreeClassifier
import numpy as np

app = Flask(__name__)
DB   = "parkos.db"
MDL  = "model.pkl"
SLOTS = 12

# ─────────────────────────────────────────────────────────────
#  DATABASE
# ─────────────────────────────────────────────────────────────
def db():
    conn = sqlite3.connect(DB)
    conn.row_factory = sqlite3.Row 
    return conn

def init_db():
    c = db()
    c.executescript("""
        CREATE TABLE IF NOT EXISTS slots (
            id          INTEGER PRIMARY KEY,
            zone        TEXT    DEFAULT 'A',
            status      TEXT    DEFAULT 'free',
            reserved_by TEXT    DEFAULT NULL,
            updated_at  TEXT
        );
        CREATE TABLE IF NOT EXISTS history (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            slot_id       INTEGER,
            status        TEXT,
            hour          INTEGER,
            day_of_week   INTEGER,
            total_occupied INTEGER,
            ts            TEXT
        );
        CREATE TABLE IF NOT EXISTS bookings (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            slot_id    INTEGER,
            name       TEXT,
            vehicle    TEXT,
            parking_time  TEXT,
            duration      INTEGER,
            created_at TEXT
        );
    """)
    # Seed slots if needed
    for i in range(1, SLOTS + 1):
        zone = "A" if i <= 6 else "B"
        c.execute("INSERT OR IGNORE INTO slots (id, zone, status, updated_at) VALUES (?,?,?,?)",
                  (i, zone, "free", datetime.now().isoformat()))
    c.commit()
    c.close()

def seed_history():
    c = db()
    count = c.execute("SELECT COUNT(*) FROM history").fetchone()[0]
    if count > 300:
        c.close(); return
    base = datetime.now() - timedelta(days=30)
    rows = []
    for day in range(30):
        dt  = base + timedelta(days=day)
        dow = dt.weekday()
        for h in range(24):
            prob = _hour_prob(h, dow)
            occ  = max(0, min(SLOTS, round(SLOTS * prob + random.gauss(0, 1))))
            for s in range(1, SLOTS + 1):
                rows.append((s, "occupied" if s <= occ else "free",
                              h, dow, occ,
                              (dt + timedelta(hours=h)).isoformat()))
    c.executemany(
        "INSERT INTO history (slot_id,status,hour,day_of_week,total_occupied,ts) VALUES (?,?,?,?,?,?)",
        rows)
    c.commit(); c.close()

def _hour_prob(h, dow):
    """Weekday / weekend occupancy probability curves."""
    if dow < 5:
        curve = [(0,6,0.10),(6,9,0.55),(9,12,0.80),(12,15,0.85),
                 (15,18,0.92),(18,21,0.60),(21,24,0.20)]
    else:
        curve = [(0,6,0.08),(6,10,0.25),(10,14,0.65),(14,19,0.80),
                 (19,22,0.50),(22,24,0.15)]
    for lo,hi,p in curve:
        if lo <= h < hi: return p
    return 0.3

# ─────────────────────────────────────────────────────────────
#  ML MODEL
# ─────────────────────────────────────────────────────────────
_model = None

def train():
    global _model
    c   = db()
    rows = c.execute("SELECT hour,day_of_week,total_occupied FROM history").fetchall()
    c.close()
    if len(rows) < 50: return
    X = [[r["hour"], r["day_of_week"]] for r in rows]
    y = []
    for r in rows:
        pct = r["total_occupied"] / SLOTS * 100
        y.append(0 if pct < 35 else 1 if pct < 70 else 2)
    clf = DecisionTreeClassifier(max_depth=6, random_state=42)
    clf.fit(X, y)
    _model = clf
    with open(MDL, "wb") as f: pickle.dump(clf, f)

def load_model():
    global _model
    if os.path.exists(MDL):
        with open(MDL, "rb") as f: _model = pickle.load(f)
    elif _model is None: train()

def predict_now(hour=None, dow=None):
    load_model()
    if _model is None:
        return {"demand_level":"Medium","occupancy_pct":50,"confidence":0.5}
    now = datetime.now()
    h   = hour if hour is not None else now.hour
    d   = dow  if dow  is not None else now.weekday()
    proba = _model.predict_proba([[h, d]])[0]
    pred  = int(np.argmax(proba))
    conf  = float(np.max(proba))
    label = ["Low","Medium","High"][pred]
    base  = [22, 52, 80][pred]
    pct   = max(5, min(99, base + random.randint(-8, 8)))
    return {"demand_level": label, "occupancy_pct": pct,
            "confidence": round(conf, 2), "hour": h,
            "day": ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"][d]}

# ─────────────────────────────────────────────────────────────
#  SIMULATION (NO THREADING — triggered by API call)
# ─────────────────────────────────────────────────────────────
def simulate_step():
    """Advance slot states one step using time-of-day weighted logic."""
    now  = datetime.now()
    h, d = now.hour, now.weekday()
    prob = _hour_prob(h, d)

    c = db()
    rows = c.execute("SELECT id, status, reserved_by FROM slots").fetchall()
    changed = 0
    for slot in rows:
        if slot["reserved_by"]: continue          # skip reserved
        cur = slot["status"]
        r   = random.random()
        if cur == "free"     and r < prob * 0.25:
            c.execute("UPDATE slots SET status='occupied', updated_at=? WHERE id=?",
                      (now.isoformat(), slot["id"]))
            changed += 1
        elif cur == "occupied" and r < (1 - prob) * 0.20:
            c.execute("UPDATE slots SET status='free', updated_at=? WHERE id=?",
                      (now.isoformat(), slot["id"]))
            changed += 1

    # Log to history
    occ = c.execute("SELECT COUNT(*) FROM slots WHERE status='occupied'").fetchone()[0]
    c.execute("""INSERT INTO history (slot_id,status,hour,day_of_week,total_occupied,ts)
                 VALUES (0,'snapshot',?,?,?,?)""",
              (h, d, occ, now.isoformat()))
    c.commit(); c.close()
    train()
    return changed

# ─────────────────────────────────────────────────────────────
#  ROUTES
# ─────────────────────────────────────────────────────────────
@app.route("/")
def landing(): return render_template("landing.html")

@app.route("/dashboard")
def dashboard(): return render_template("dashboard.html")

@app.route("/slots")
def get_slots():
    c = db()
    slots = [dict(r) for r in c.execute("SELECT * FROM slots ORDER BY id").fetchall()]
    c.close()
    free  = sum(1 for s in slots if s["status"] == "free")
    occ   = sum(1 for s in slots if s["status"] == "occupied")
    resv  = sum(1 for s in slots if s["status"] == "reserved")
    # TOTAL ACTIVE LOAD
    active = occ + resv 
    za    = [s for s in slots if s["zone"] == "A"]
    zb    = [s for s in slots if s["zone"] == "B"]
    return jsonify({
        "slots": slots,
        "summary": {
            "total": SLOTS, "free": free, "occupied": occ,
            "reserved": resv,
            "active": active,
            "occupancy_pct": round(active / SLOTS * 100, 1)
        },
        "zones": {

            "A": {
                "free": sum(
                    1 for s in za
                    if s["status"] == "free"
                ),
                "reserved": sum(
                    1 for s in za
                    if s["status"] == "reserved"
                ),
                "occupied": sum(
                    1 for s in za
                    if s["status"] == "occupied"
                ),
                "total": 6
            },

            "B": {
                "free": sum(
                    1 for s in zb
                    if s["status"] == "free"
                ),
                "reserved": sum(
                    1 for s in zb
                    if s["status"] == "reserved"
                ),
                "occupied": sum(
                    1 for s in zb
                    if s["status"] == "occupied"
                ),
                "total": 6
            }
        },
        "last_updated": datetime.now().strftime("%H:%M:%S")
    })

@app.route("/simulate", methods=["POST"])
def simulate():
    changed = simulate_step()
    return jsonify({"success": True, "changed": changed,
                    "time": datetime.now().strftime("%H:%M:%S")})

@app.route("/update", methods=["POST"])
def update_slot():

    d = request.get_json()

    sid = d.get("slot_id")

    st = d.get("status")

    # Allowed states
    if not sid or st not in ("free", "occupied"):

        return jsonify({
            "error": "invalid"
        }), 400

    c = db()

   # FREE → clear reservation + release slot
    if st == "free":

      c.execute("""
        UPDATE slots
        SET status=?,
            updated_at=?,
            reserved_by=NULL
        WHERE id=?
    """,
    (
        st,
        datetime.now().isoformat(),
        sid
    ))

    # RESERVED → OCCUPIED
    # keep reserved_by
    else:

      c.execute("""
        UPDATE slots
        SET status=?,
            updated_at=?
        WHERE id=?
    """,
    (
        st,
        datetime.now().isoformat(),
        sid
    ))

    # Current occupancy count
    occ = c.execute("""
        SELECT COUNT(*)
        FROM slots
        WHERE status IN ('occupied','reserved')
    """).fetchone()[0]

    h = datetime.now().hour

    dow = datetime.now().weekday()

    # Save history
    c.execute("""
        INSERT INTO history
        (
            slot_id,
            status,
            hour,
            day_of_week,
            total_occupied,
            ts
        )
        VALUES (?,?,?,?,?,?)
    """,
    (
        sid,
        st,
        h,
        dow,
        occ,
        datetime.now().isoformat()
    ))

    c.commit()

    c.close()

    # Retrain ML
    train()

    return jsonify({
        "success": True
    })


@app.route("/reserve", methods=["POST"])
def reserve():

    d = request.get_json()

    sid = d.get("slot_id")

    name = d.get("name", "Guest").strip() or "Guest"

    veh = d.get("vehicle", "").strip()

    parking_time = d.get("parking_time")

    duration = d.get("duration")

    # Validation
    if not sid:

        return jsonify({
            "error": "Invalid slot"
        }), 400

    if not parking_time:

        return jsonify({
            "error": "Parking time required"
        }), 400

    c = db()

    row = c.execute("""
        SELECT status
        FROM slots
        WHERE id=?
    """,
    (sid,)
    ).fetchone()

    # Only free slots can be reserved
    if not row or row["status"] != "free":

        c.close()

        return jsonify({
            "error": "Slot not available"
        }), 400

    now = datetime.now().isoformat()

    # RESERVED STATE (IMPORTANT FIX)
    c.execute("""
        UPDATE slots
        SET status='reserved',
            reserved_by=?,
            updated_at=?
        WHERE id=?
    """,
    (
        name,
        now,
        sid
    ))

    # Save booking
    c.execute("""
        INSERT INTO bookings
        (
            slot_id,
            name,
            vehicle,
            parking_time,
            duration,
            created_at
        )
        VALUES (?,?,?,?,?,?)
    """,
    (
        sid,
        name,
        veh,
        parking_time,
        duration,
        now
    ))

    # Current occupancy count
    occ = c.execute("""
        SELECT COUNT(*)
        FROM slots
        WHERE status IN ('occupied','reserved')
    """).fetchone()[0]

    h = datetime.now().hour

    dow = datetime.now().weekday()

    # Save reservation history
    c.execute("""
        INSERT INTO history
        (
            slot_id,
            status,
            hour,
            day_of_week,
            total_occupied,
            ts
        )
        VALUES (?,?,?,?,?,?)
    """,
    (
        sid,
        "reserved",
        h,
        dow,
        occ,
        now
    ))

    c.commit()

    c.close()

    # Retrain ML
    train()

    return jsonify({
        "success": True,
        "message": "Reservation successful"
    })

@app.route("/predict")
def predict():
    cur = predict_now()
    forecast = []
    now = datetime.now()
    for offset in range(1, 9):
        fh = (now.hour + offset) % 24
        fd = (now.weekday() + (now.hour + offset) // 24) % 7
        forecast.append(predict_now(fh, fd))
    return jsonify({"current": cur, "forecast": forecast})

@app.route("/history")
def history():
    c = db()
    hourly = [dict(r) for r in c.execute("""
        SELECT hour,
               ROUND(AVG(total_occupied)*100.0/?,1) AS avg_pct
        FROM history WHERE slot_id=0
        GROUP BY hour ORDER BY hour""", (SLOTS,)).fetchall()]
    daily = [dict(r) for r in c.execute("""
        SELECT day_of_week,
               ROUND(AVG(total_occupied)*100.0/?,1) AS avg_pct
        FROM history WHERE slot_id=0
        GROUP BY day_of_week ORDER BY day_of_week""", (SLOTS,)).fetchall()]
    heatmap = [dict(r) for r in c.execute("""
        SELECT day_of_week,
               CASE WHEN hour<6 THEN 0 WHEN hour<12 THEN 1
                    WHEN hour<18 THEN 2 ELSE 3 END AS ts,
               ROUND(AVG(total_occupied)*100.0/?,1) AS avg_pct
        FROM history WHERE slot_id=0
        GROUP BY day_of_week, ts""", (SLOTS,)).fetchall()]
    c.close()
    return jsonify({"hourly": hourly, "daily": daily, "heatmap": heatmap})

# ─────────────────────────────────────────────────────────────
if __name__ == "__main__":
    init_db()
    seed_history()
    train()
    app.run(debug=True, port=5000)
