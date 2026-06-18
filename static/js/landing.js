/* ── ParkOS Landing JS ───────────────────────────────────── */
"use strict";

// ─── Navbar scroll ────────────────────────────────────────
window.addEventListener("scroll", () => {
  document.querySelector("nav")?.classList.toggle("scrolled", window.scrollY > 60);
});

// ─── Scroll reveal ────────────────────────────────────────
const revealObs = new IntersectionObserver((entries) => {
  entries.forEach((entry, i) => {
    if (entry.isIntersecting) {
      setTimeout(() => entry.target.classList.add("in"), i * 90);
    }
  });
}, { threshold: 0.1 });
document.querySelectorAll(".reveal").forEach(el => revealObs.observe(el));

// ─── Mobile nav ───────────────────────────────────────────
function toggleNav() {
  const links = document.getElementById("navLinks");
  if (!links) return;
  const open = links.style.display === "flex";
  Object.assign(links.style, {
    display:         open ? "none" : "flex",
    flexDirection:   "column",
    position:        "fixed",
    top:             "68px",
    left:            "0",
    right:           "0",
    background:      "rgba(8,11,20,.98)",
    padding:         "24px 28px",
    borderBottom:    "1px solid var(--border)",
    gap:             "20px",
    zIndex:          "99"
  });
}

// ─── Live data for landing preview ────────────────────────
async function fetchLivePreview() {
  try {
    const res  = await fetch("/slots");
    const data = await res.json();
    const s    = data.summary;

    setVal("pvFree",    s.free);
    setVal("pvOcc",     s.occupied);
    setVal("pvPct",     s.occupancy_pct + "%");
    setVal("heroFree",  s.free);

    // Hero mini-card slots
    const mini = document.getElementById("heroSlots");
    if (mini) {
      mini.innerHTML = "";
      data.slots.forEach(sl => {
        const isRes = !!sl.reserved_by;
        const cls   = isRes ? "r" : sl.status === "free" ? "f" : "o";
        const ico   = isRes ? "🟡" : sl.status === "free" ? "🟢" : "🔴";
        mini.innerHTML += `<div class="ms-slot ${cls}"><span class="ms-ico">${ico}</span>B${String(sl.id).padStart(2,"0")}</div>`;
      });
    }

    // Preview grid
    const pvg = document.getElementById("pvGrid");
    if (pvg) {
      pvg.innerHTML = "";
      data.slots.forEach(sl => {
        const isRes = !!sl.reserved_by;
        const cls   = isRes ? "r" : sl.status === "free" ? "f" : "o";
        const ico   = isRes ? "🟡" : sl.status === "free" ? "🟢" : "🔴";
        pvg.innerHTML += `<div class="pv-slot ${cls}"><span style="font-size:16px">${ico}</span>B${String(sl.id).padStart(2,"0")}</div>`;
      });
    }

    // Mini card stats
    setVal("miniCardFree", s.free);
    setVal("miniCardOcc",  s.occupied);
    setVal("miniCardPct",  s.occupancy_pct + "%");

  } catch(e) {
    // Server may not be up yet — silently skip
  }
}

function setVal(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

// ─── Init ─────────────────────────────────────────────────
fetchLivePreview();
setInterval(fetchLivePreview, 8000);
