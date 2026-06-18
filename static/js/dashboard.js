/* ═══════════════════════════════════════════════════════════
   ParkOS — Dashboard JS
   No threading. All updates via fetch() and setInterval().
   ═══════════════════════════════════════════════════════════ */
"use strict";

// ── State ────────────────────────────────────────────────────
const STATE = {
    slots: [],
    zone: "all",
    reservingId: null,
    prevFree: null,
    activePanel: "Overview",
    charts: { hourly: null, daily: null, hourly2: null, daily2: null, peak: null },
    lastHistory: null,
    lastPred: null,
};

// ── Micro-utils ──────────────────────────────────────────────
const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);
const setEl = (id, v) => { const e = $("" + id); if (e) e.textContent = v; };
const fill = (id, p) => { const e = $("" + id); if (e) e.style.width = Math.max(0, Math.min(100, p)) + "%"; };
const padId = n => String(n).padStart(2, "0");
const hrLabel = h => h < 6 ? "Night" : h < 12 ? "Morning" : h < 18 ? "Afternoon" : "Evening";

// ── Toast ────────────────────────────────────────────────────
function toast(msg, color = "var(--accent)") {
    const el = $("toast");
    if (!el) return;
    el.textContent = msg;
    el.style.borderLeftColor = color;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 3500);
}

// ── FETCH: Slots ─────────────────────────────────────────────
async function fetchSlots() {
    try {
        const d = await (await fetch("/slots")).json();
        STATE.slots = d.slots;
        const s = d.summary,
            z = d.zones;

        setEl("sFree", s.free);
        setEl("sOcc", s.occupied);
        setEl("sPct", s.occupancy_pct + "%");
        setEl("sResv", s.reserved || 0);
        setEl("lastUpd", "Updated " + d.last_updated);

        fill("barFree", (s.free / 12) * 100);
        fill("barOcc", s.occupancy_pct);
        fill("barPct", s.occupancy_pct);
        fill("barResv", ((s.reserved || 0) / 12) * 100);

        const pEl = $("sPct");
        if (pEl) pEl.style.color = s.occupancy_pct > 70 ? "var(--red)" : s.occupancy_pct > 40 ? "var(--amber)" : "var(--green)";

        if (STATE.prevFree !== null) {
            const delta = s.free - STATE.prevFree,
                pill = $("freePill");
            if (pill) {
                pill.textContent = delta >= 0 ? `↑ ${s.free}` : `↓ ${s.free}`;
                pill.className = "stat-pill " + (delta >= 0 ? "pill-up" : "pill-dn");
            }
        }
        STATE.prevFree = s.free;

        setEl("zaFree", z.A.free);
        setEl("zaTotal", z.A.total);
        setEl("zbFree", z.B.free);
        setEl("zbTotal", z.B.total);
        fill("zaBar", (z.A.free / z.A.total) * 100);
        fill("zbBar", (z.B.free / z.B.total) * 100);

        updateArc(s.occupancy_pct);
        renderGrid();

        if (s.free === 0) toast("🚨 Parking FULL!", "var(--red)");
        else if (s.free <= 2) toast(`⚠ Only ${s.free} bay(s) left!`, "var(--red)");
    } catch (e) { console.error("fetchSlots:", e); }
}

// ── Donut arc ────────────────────────────────────────────────
function updateArc(pct) {
    const arc = $("occArc");
    if (!arc) return;
    const circ = 2 * Math.PI * 52;
    arc.style.strokeDasharray = `${(pct/100)*circ} ${circ}`;
    arc.style.stroke = pct > 70 ? "var(--red)" : pct > 40 ? "var(--amber)" : "var(--green)";
    setEl("arcPct", pct + "%");
}

// ── Slot grid ────────────────────────────────────────────────
function renderGrid() {
    const grid = $("slotGrid");
    if (!grid) return;
    const visible = STATE.zone === "all" ? STATE.slots : STATE.slots.filter(s => s.zone === STATE.zone);
    grid.innerHTML = "";
    visible.forEach(slot => {
        const isRes = slot.status === "reserved";

        const cls =
            slot.status === "free" ?
            "free" :
            isRes ?
            "reserved" :
            "occupied";

        const ico =
            slot.status === "free" ?
            "🟢" :
            isRes ?
            "🟡" :
            "🔴";

        const lbl =
            slot.status === "free" ?
            "FREE" :
            isRes ?
            "RESERVED" :
            "OCCUPIED";

        const who =
            slot.reserved_by ?
            `<span class="slot-who">${slot.reserved_by}</span>` :
            "";
        const card = document.createElement("div");
        card.className = "slot-card " + cls;
        card.title =
            slot.status === "free" ?
            "Click to reserve" :
            isRes ?
            `Reserved by ${slot.reserved_by} — click to check-in` :
            "Occupied — click to release";
        card.innerHTML = `<span class="slot-zone">${slot.zone}</span><span class="slot-ico">${ico}</span><span class="slot-id">B${padId(slot.id)}</span><span class="slot-st">${lbl}</span>${who}`;
        card.addEventListener("click", async() => {

            // FREE → OPEN RESERVE
            if (slot.status === "free") {

                openReserve(slot.id);
            }

            // RESERVED → OCCUPIED
            else if (slot.status === "reserved") {

                try {

                    const d = await (
                        await fetch("/update", {
                            method: "POST",

                            headers: {
                                "Content-Type": "application/json"
                            },

                            body: JSON.stringify({
                                slot_id: slot.id,
                                status: "occupied"
                            })
                        })
                    ).json();

                    if (d.success) {

                        toast(
                            `🚗 Bay B${padId(slot.id)} checked-in`,
                            "var(--amber)"
                        );

                        await fetchSlots();

                        await fetchPrediction();
                    }

                } catch (e) {

                    toast(
                        "Check-in failed",
                        "var(--red)"
                    );
                }
            }

            // OCCUPIED → FREE
            else {

                releaseSlot(slot.id);
            }
        });
        grid.appendChild(card);
    });
}

function setZone(z) {
    STATE.zone = z;
    $$(".ztab").forEach(t => t.classList.remove("active"));
    const tab = $("ztab" + (z === "all" ? "All" : z));
    if (tab) tab.classList.add("active");
    renderGrid();
}

// ── Release slot ─────────────────────────────────────────────
async function releaseSlot(id) {
    try {
        const d = await (await fetch("/update", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slot_id: id, status: "free" }) })).json();
        if (d.success) {
            toast(`Bay B${padId(id)} released ✓`, "var(--green)");
            await fetchSlots();
            await fetchPrediction();
        }
    } catch (e) { toast("Error releasing slot", "var(--red)"); }
}

// ── Simulate traffic ─────────────────────────────────────────
async function simulateTraffic() {
    const btn = $("simBtn");
    if (btn) {
        btn.disabled = true;
        btn.textContent = "Simulating…";
    }
    try {
        const d = await (await fetch("/simulate", { method: "POST" })).json();
        const note = d.changed > 0 ? `⚡ ${d.changed} slot(s) changed (${hrLabel(new Date().getHours())} pattern)` : "⚡ Simulation ran — no changes this cycle";
        toast(note, "var(--accent)");
        await fetchSlots();
        await fetchPrediction();
        await fetchCharts();
    } catch (e) { toast("Simulation failed", "var(--red)"); } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = "⚡ Simulate Traffic";
        }
    }
}

// ── Reserve modal ────────────────────────────────────────────
function openReserve(id) {
    STATE.reservingId = id;
    const slot = STATE.slots.find(s => s.id === id);
    setEl("modalSub", `Bay B${padId(id)} · Zone ${slot?.zone??"?"}`);
    $("rName").value = "";
    $("rVehicle").value = "";
    $("reserveModal").classList.add("open");
    setTimeout(() => $("rName").focus(), 100);
}

function closeModal(e) {
    if (!e || e.target === $("reserveModal")) {
        $("reserveModal").classList.remove("open");
        STATE.reservingId = null;
    }
}
document.addEventListener("keydown", e => {

    if (e.key === "Escape") {
        closeModal();
    }

    const modal = $("reserveModal");

    if (
        e.key === "Enter" &&
        modal &&
        modal.classList.contains("open")
    ) {
        confirmReserve();
    }

});
async function confirmReserve() {
    const name = $("rName").value.trim() || "Guest";
    const veh = $("rVehicle").value.trim() || "—";
    const parkingTime = $("rTime").value;
    const duration = $("rDuration").value;

    if (!STATE.reservingId) return;
    // Validation
    if (!parkingTime) {
        toast("⚠ Please select parking time", "var(--amber)");
        return;
    }
    try {
        const d = await (await fetch("/reserve", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                slot_id: STATE.reservingId,
                name: name,
                vehicle: veh,
                parking_time: parkingTime,
                duration: duration
            })
        })).json();
        if (d.success) {
            toast(`✅ Bay B${padId(STATE.reservingId)} reserved for ${name}`, "var(--green)");
            closeModal();
            await fetchSlots();
        } else toast("⚠ " + (d.error || "Slot unavailable"), "var(--red)");
    } catch (e) { toast("Reservation error", "var(--red)"); }
}

// ── Prediction ───────────────────────────────────────────────
async function fetchPrediction() {
    try {
        const data = await (await fetch("/predict")).json();
        STATE.lastPred = data;
        renderPrediction(data, ""); // overview
        renderPrediction(data, "2"); // prediction panel
    } catch (e) { console.error("fetchPrediction:", e); }
}

function renderPrediction(data, sfx) {
    const cur = data.current;
    const block = $("demandBlock" + sfx);
    if (block) block.className = "demand-block " + cur.demand_level;
    setEl("demandLevel" + sfx, cur.demand_level + " Demand");
    setEl("demandDay" + sfx, cur.day + " · " + hrLabel(cur.hour));
    setEl("predPct" + sfx, "Occupancy: " + cur.occupancy_pct + "%");
    setEl("predConf" + sfx, "Confidence: " + Math.round(cur.confidence * 100) + "%");
    fill("predFill" + sfx, cur.occupancy_pct);
    const fc = $("forecastList" + sfx);
    if (fc) {
        fc.innerHTML = "";
        data.forecast.slice(0, sfx === "2" ? 8 : 5).forEach(f => {
            fc.innerHTML += `<div class="fc-item"><span class="fc-time">${padId(f.hour)}:00</span><span class="fc-pct">${f.occupancy_pct}%</span><span class="fc-chip ${f.demand_level}">${f.demand_level}</span></div>`;
        });
    }
}

// ── Charts ───────────────────────────────────────────────────
const CHART_BASE = {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 600 },
    plugins: {
        legend: { display: false },
        tooltip: {
            backgroundColor: "#111e33",
            borderColor: "#1c2f4a",
            borderWidth: 1,
            titleColor: "#8aa8cc",
            bodyColor: "#e2eeff",
            padding: 10,
            callbacks: { label: ctx => ` ${ctx.parsed.y??ctx.parsed.x}% occupancy` }
        }
    },
    scales: {
        x: { grid: { color: "rgba(59,126,255,.06)" }, ticks: { color: "#4d6a8a", font: { size: 10, family: "Space Mono" } } },
        y: { grid: { color: "rgba(59,126,255,.06)" }, ticks: { color: "#4d6a8a", font: { size: 10, family: "Space Mono" }, callback: v => v + "%" }, min: 0, max: 100 }
    }
};

function destroyChart(k) {
    if (STATE.charts[k]) {
        STATE.charts[k].destroy();
        STATE.charts[k] = null;
    }
}

function buildLine(cid, labels, data, key) {
    const ctx = $(cid);
    if (!ctx) return;
    destroyChart(key);
    STATE.charts[key] = new Chart(ctx, {
        type: "line",
        data: {
            labels,
            datasets: [{
                data,
                borderColor: "#3b7eff",
                backgroundColor: ctxObj => {
                    const g = ctxObj.chart.ctx.createLinearGradient(0, 0, 0, 200);
                    g.addColorStop(0, "rgba(59,126,255,.2)");
                    g.addColorStop(1, "rgba(59,126,255,.01)");
                    return g;
                },
                fill: true,
                tension: .42,
                pointRadius: 3,
                pointHoverRadius: 6,
                borderWidth: 2.5,
                pointBackgroundColor: "#3b7eff",
                pointBorderColor: "#0f1929",
                pointBorderWidth: 2
            }]
        },
        options: {...CHART_BASE }
    });
}

function buildBar(cid, labels, data, key) {
    const ctx = $(cid);
    if (!ctx) return;
    destroyChart(key);
    STATE.charts[key] = new Chart(ctx, {
        type: "bar",
        data: {
            labels,
            datasets: [{
                data,
                backgroundColor: data.map(v => v > 70 ? "rgba(255,77,109,.55)" : v > 40 ? "rgba(245,166,35,.5)" : "rgba(34,217,132,.45)"),
                hoverBackgroundColor: data.map(v => v > 70 ? "rgba(255,77,109,.8)" : v > 40 ? "rgba(245,166,35,.75)" : "rgba(34,217,132,.7)"),
                borderRadius: 8,
                borderSkipped: false
            }]
        },
        options: {...CHART_BASE }
    });
}

function buildPeakBar(cid, labels, data, key) {
    const ctx = $(cid);
    if (!ctx) return;
    destroyChart(key);
    STATE.charts[key] = new Chart(ctx, {
        type: "bar",
        data: {
            labels,
            datasets: [{
                data,
                backgroundColor: data.map(v => v > 70 ? "rgba(255,77,109,.55)" : v > 40 ? "rgba(245,166,35,.5)" : "rgba(34,217,132,.45)"),
                borderRadius: 6,
                borderSkipped: false
            }]
        },
        options: {...CHART_BASE,
            indexAxis: "y",
            scales: {
                x: {...CHART_BASE.scales.x, min: 0, max: 100, ticks: {...CHART_BASE.scales.x.ticks, callback: v => v + "%" } },
                y: {...CHART_BASE.scales.y, grid: { display: false } }
            }
        }
    });
}

async function fetchCharts() {
    try {
        const data = await (await fetch("/history")).json();
        STATE.lastHistory = data;
        applyCharts(data);
    } catch (e) { console.error("fetchCharts:", e); }
}

function applyCharts(data) {
    const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const hLabels = data.hourly.map(r => padId(r.hour) + "h");
    const hData = data.hourly.map(r => r.avg_pct || 0);
    const dData = Array(7).fill(0);
    data.daily.forEach(r => { dData[r.day_of_week] = r.avg_pct || 0; });

    buildLine("hourlyChart", hLabels, hData, "hourly");
    buildBar("dailyChart", DAYS, dData, "daily");
    buildHeatmap("heatmapWrap", data.heatmap);
    buildLine("hourlyChart2", hLabels, hData, "hourly2");
    buildBar("dailyChart2", DAYS, dData, "daily2");
    buildHeatmap("heatmapWrap2", data.heatmap);

    const sorted = [...data.hourly].sort((a, b) => (b.avg_pct || 0) - (a.avg_pct || 0)).slice(0, 8);
    buildPeakBar("peakChart", sorted.map(r => padId(r.hour) + ":00"), sorted.map(r => r.avg_pct || 0), "peak");

    const avg = hData.length ? Math.round(hData.reduce((a, b) => a + b, 0) / hData.length) : 0;
    const peak = Math.max(...hData, 0);
    const low = Math.min(...hData.filter(v => v > 0), 100);
    setEl("aAvg", avg + "%");
    setEl("aPeak", peak + "%");
    setEl("aLow", low + "%");
    setEl("aPeakHr", padId(hData.indexOf(peak)) + ":00");
    setEl("aBusiest", DAYS[dData.indexOf(Math.max(...dData))] || "—");
    setEl("aQuietest", DAYS[dData.indexOf(Math.min(...dData))] || "—");
}

function buildHeatmap(wid, rows) {
    const wrap = $(wid);
    if (!wrap) return;
    while (wrap.children.length > 5) wrap.removeChild(wrap.lastChild);
    const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const TIMES = ["Night", "Morn", "Aftn", "Even"];
    DAYS.forEach((d, di) => {
        const lbl = document.createElement("div");
        lbl.className = "hm-l";
        lbl.textContent = d;
        wrap.appendChild(lbl);
        for (let ts = 0; ts < 4; ts++) {
            const row = rows.find(r => r.day_of_week === di && r.ts === ts);
            const pct = row && row.avg_pct ? row.avg_pct : 0;
            const cell = document.createElement("div");
            cell.className = "hm-c";
            cell.style.background = `rgba(${Math.round(255*(pct/100))},${Math.round(140*(1-pct/100))},70,${0.1+(pct/100)*0.75})`;
            cell.innerHTML = `<div class="hm-tip">${d} ${TIMES[ts]}: ${pct}%</div>`;
            wrap.appendChild(cell);
        }
    });
}

// ── Sidebar nav ──────────────────────────────────────────────
function navTo(section) {
    STATE.activePanel = section;
    $$(".sb-item[data-panel]").forEach(el => el.classList.remove("active"));
    const navEl = $("nav" + section);
    if (navEl) navEl.classList.add("active");
    ["Overview", "Analytics", "Prediction"].forEach(p => {
        const el = $("panel" + p);
        if (el) el.style.display = p === section ? "contents" : "none";
    });
    if ((section === "Analytics" || section === "Overview") && STATE.lastHistory)
        requestAnimationFrame(() => applyCharts(STATE.lastHistory));
    if (section === "Prediction" && STATE.lastPred)
        renderPrediction(STATE.lastPred, "2");
}

// ── Mobile sidebar ───────────────────────────────────────────
function toggleSidebar() {
    const sidebar = $("sidebar");

    if (sidebar) {
        sidebar.classList.toggle("open");
    }
}
document.addEventListener("click", e => {

    const sb = $("sidebar");

    if (
        sb &&
        sb.classList.contains("open") &&
        !sb.contains(e.target) &&
        !e.target.closest("#menuBtn")
    ) {
        sb.classList.remove("open");
    }
});


// ── Init ─────────────────────────────────────────────────────
(async function init() {
    await fetchSlots();
    await fetchPrediction();
    await fetchCharts();
    setInterval(fetchSlots, 8000);
    setInterval(fetchPrediction, 12000);
    setInterval(fetchCharts, 60000);
})();