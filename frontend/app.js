const state = {
  data: null,
  donutDataset: "msnbc",
  classifierDataset: "msnbc",
  sequence: [],
};

const TAB_TITLES = {
  overview: "Overview",
  msnbc: "News Browsing",
  retail: "Country Comparison",
  regions: "Region Shoppers",
  classifier: "Test a Path",
};

const fmtInt = (n) => (n == null ? "—" : Number(n).toLocaleString());
const fmtPct = (v, digits = 1) => (v == null ? "—" : `${(Number(v) * 100).toFixed(digits)}%`);
const fmtP = (v) => {
  if (v == null) return "—";
  const num = Number(v);
  return num < 0.0001 ? num.toExponential(2) : num.toFixed(4);
};

function setStatus(kind, text) {
  const pill = document.getElementById("backend-status");
  pill.className = `status-pill ${kind}`;
  pill.innerHTML = `<span class="dot"></span> ${text}`;
}

function showError(msg) {
  const banner = document.getElementById("error-banner");
  if (!msg) {
    banner.classList.add("hidden");
    banner.textContent = "";
    return;
  }
  banner.textContent = msg;
  banner.classList.remove("hidden");
}

function switchTab(tabId) {
  document.querySelectorAll(".nav-item").forEach((btn) => {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `tab-${tabId}`);
  });
  document.getElementById("page-title").textContent = TAB_TITLES[tabId] || "Overview";
}

async function fetchResults() {
  const minSupport = parseFloat(document.getElementById("min-support").value) / 100;
  const alpha = parseFloat(document.getElementById("alpha").value);
  const maxProfiles = parseInt(document.getElementById("max-profiles").value, 10);

  const runBtn = document.getElementById("run-btn");
  runBtn.disabled = true;
  runBtn.textContent = "Updating...";
  setStatus("status-loading", "Updating...");
  showError(null);

  try {
    const res = await fetch(`/api/results?min_support=${minSupport}&alpha=${alpha}&max_profiles=${maxProfiles}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || "Failed to load data.");
    state.data = json;
    renderAll();
    setStatus("status-ok", "Live Backend Ready");
  } catch (err) {
    showError(err.message);
    setStatus("status-error", "Connection Error");
  } finally {
    runBtn.disabled = false;
    runBtn.textContent = "Update";
  }
}

function renderAll() {
  const d = state.data;
  if (!d) return;

  document.getElementById("kpi-msnbc-sessions").textContent = fmtInt(d.summary.msnbc_sessions);
  document.getElementById("kpi-msnbc-paths").textContent = `${fmtInt(d.summary.msnbc_frequent_paths)} common paths found`;
  document.getElementById("kpi-retail-sessions").textContent = fmtInt(d.summary.retail_sessions);
  document.getElementById("kpi-retail-geo").textContent = `${fmtInt(d.summary.poland_sessions)} Poland · ${fmtInt(d.summary.other_country_sessions)} Other`;
  document.getElementById("kpi-geo-sig").textContent = `${d.summary.bonferroni_significant} / ${d.summary.fdr_significant}`;
  document.getElementById("kpi-geo-sub").textContent = `Out of ${d.summary.tested_profiles} tested profiles`;
  document.getElementById("kpi-online-sessions").textContent = fmtInt(d.summary.online_shoppers_sessions);

  renderAreaChart(d);
  renderDonutChart(d);
  renderInsights(d);
  renderTopPathsProgress(d);
  renderMsnbcTables(d);
  renderRetailTables(d);
  renderRegionsView(d);
  renderCategoryChips();
}

function renderAreaChart(d) {
  const rows = d.retail_geography_tests.slice(0, 10);
  const w = 640;
  const h = 250;
  const pad = { top: 20, right: 20, bottom: 48, left: 42 };
  const innerW = w - pad.left - pad.right;
  const innerH = h - pad.top - pad.bottom;

  const maxRate = Math.max(
    ...rows.flatMap((r) => [r.poland_profile_rate || 0, r.other_country_profile_rate || 0]),
    0.05
  );
  const yMax = Math.ceil(maxRate * 100 / 5) * 5 / 100;

  const xPos = (i) => pad.left + (rows.length > 1 ? (i / (rows.length - 1)) * innerW : innerW / 2);
  const yPos = (val) => pad.top + innerH - ((val || 0) / yMax) * innerH;

  const polandPts = rows.map((r, i) => [xPos(i), yPos(r.poland_profile_rate)]);
  const otherPts = rows.map((r, i) => [xPos(i), yPos(r.other_country_profile_rate)]);

  const linePath = (pts) => pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const areaPath = (pts) =>
    `${linePath(pts)} L${pts[pts.length - 1][0].toFixed(1)},${pad.top + innerH} L${pts[0][0].toFixed(1)},${pad.top + innerH} Z`;

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const y = pad.top + innerH * (1 - f);
      const label = `${Math.round(yMax * f * 100)}%`;
      return `
        <line x1="${pad.left}" y1="${y}" x2="${w - pad.right}" y2="${y}" stroke="#e5e7eb" stroke-dasharray="3,3" />
        <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" font-size="10" fill="#6b7280">${label}</text>`;
    })
    .join("");

  const xLabels = rows
    .map((r, i) => {
      const short = r.profile.replace(/ → /g, "›").slice(0, 14);
      const star = r.bonferroni_significant ? " ★" : "";
      return `<text x="${xPos(i)}" y="${h - 14}" text-anchor="middle" font-size="9.5" fill="#6b7280">${short}${star}</text>`;
    })
    .join("");

  const dots = rows
    .map((r, i) => `
      <circle cx="${polandPts[i][0]}" cy="${polandPts[i][1]}" r="4" fill="#e86a42">
        <title>${r.profile} — Poland: ${fmtPct(r.poland_profile_rate)}</title>
      </circle>
      <circle cx="${otherPts[i][0]}" cy="${otherPts[i][1]}" r="4" fill="#475569">
        <title>${r.profile} — Other: ${fmtPct(r.other_country_profile_rate)}</title>
      </circle>`)
    .join("");

  document.getElementById("svg-area-chart").innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Poland vs Other Countries Profile Rates">
      <defs>
        <linearGradient id="coralGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#e86a42" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="#e86a42" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      ${gridLines}
      <path d="${areaPath(polandPts)}" fill="url(#coralGrad)" />
      <path d="${linePath(otherPts)}" fill="none" stroke="#475569" stroke-width="2.2" stroke-dasharray="4,3" />
      <path d="${linePath(polandPts)}" fill="none" stroke="#e86a42" stroke-width="2.6" />
      ${dots}
      ${xLabels}
    </svg>`;
}

function renderDonutChart(d) {
  const profiles = state.donutDataset === "msnbc" ? d.msnbc_profiles : d.retail_profiles;
  const total = profiles.reduce((acc, r) => acc + r.sessions, 0) || 1;
  const matched = profiles
    .filter((r) => r.profile_id.startsWith("path_"))
    .reduce((acc, r) => acc + r.sessions, 0);
  const single = profiles.find((r) => r.profile_id === "single_click")?.sessions || 0;
  const other = profiles.find((r) => r.profile_id === "other_multi_click")?.sessions || 0;

  const segments = [
    { label: "Matched Top Paths", value: matched, color: "#e86a42" },
    { label: "Single-Page Visits", value: single, color: "#0f766e" },
    { label: "Other Multi-Page", value: other, color: "#94a3b8" },
  ];

  const r = 64;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  const arcs = segments
    .map((seg) => {
      const frac = seg.value / total;
      const len = frac * circ;
      const circle = `<circle cx="90" cy="90" r="${r}" fill="none" stroke="${seg.color}" stroke-width="22"
        stroke-dasharray="${len} ${circ - len}" stroke-dashoffset="${-offset}" transform="rotate(-90 90 90)">
        <title>${seg.label}: ${fmtInt(seg.value)} (${fmtPct(frac)})</title>
      </circle>`;
      offset += len;
      return circle;
    })
    .join("");

  const legend = segments
    .map(
      (s) => `
      <div class="donut-legend-row">
        <div class="donut-legend-left">
          <span class="dot-swatch" style="background:${s.color}"></span>
          <span>${s.label}</span>
        </div>
        <strong>${fmtPct(s.value / total)}</strong>
      </div>`
    )
    .join("");

  document.getElementById("svg-donut-chart").innerHTML = `
    <svg width="180" height="180" viewBox="0 0 180 180" role="img" aria-label="Visitor Segments Donut Chart">
      ${arcs}
      <text x="90" y="86" text-anchor="middle" font-size="18" font-weight="700" fill="#111827">${fmtInt(total)}</text>
      <text x="90" y="104" text-anchor="middle" font-size="11" fill="#6b7280">total visits</text>
    </svg>
    <div class="donut-legend">${legend}</div>`;
}

function renderInsights(d) {
  const topMsnbc = d.msnbc_paths[0];
  const singleMsnbc = d.msnbc_profiles.find((p) => p.profile_id === "single_click");
  const topDiff = [...d.retail_geography_tests]
    .filter((r) => r.poland_minus_other_pp != null)
    .sort((a, b) => Math.abs(b.poland_minus_other_pp) - Math.abs(a.poland_minus_other_pp))[0];

  const items = [
    {
      num: "1",
      title: "Most Popular News Journey",
      body: topMsnbc
        ? `“${topMsnbc.path}” is the #1 path, taken by ${fmtInt(topMsnbc.sessions)} visitors (${fmtPct(topMsnbc.support)}).`
        : "No paths matched the current filter.",
    },
    {
      num: "2",
      title: "1-Page Bounce Rate",
      body: singleMsnbc
        ? `${fmtPct(singleMsnbc.profile_share)} of news visitors (${fmtInt(singleMsnbc.sessions)}) leave after viewing just 1 page.`
        : "No single-click data.",
    },
    {
      num: "3",
      title: "Biggest Country Difference",
      body: topDiff
        ? `“${topDiff.profile}” is ${Math.abs(topDiff.poland_minus_other_pp).toFixed(1)} percentage points ${topDiff.poland_minus_other_pp >= 0 ? "higher in Poland" : "higher outside Poland"}.`
        : "Not enough regional data.",
    },
  ];

  document.getElementById("insights-list").innerHTML = items
    .map(
      (it) => `
      <div class="takeaway-item">
        <div class="takeaway-badge">${it.num}</div>
        <div>
          <strong>${it.title}</strong>
          <p>${it.body}</p>
        </div>
      </div>`
    )
    .join("");
}

function renderTopPathsProgress(d) {
  const top = d.msnbc_paths.slice(0, 6);
  const maxS = Math.max(...top.map((p) => p.support), 0.01);
  document.getElementById("chart-msnbc-paths").innerHTML = top
    .map(
      (p) => `
      <div class="prog-row">
        <div>
          <div class="prog-top">
            <span class="prog-name">${p.path}</span>
            <span class="prog-pct">${fmtPct(p.support)}</span>
          </div>
          <div class="prog-track">
            <div class="prog-fill" style="width:${(p.support / maxS) * 100}%"></div>
          </div>
        </div>
        <div class="prog-count">${fmtInt(p.sessions)}</div>
      </div>`
    )
    .join("");
}

function renderMsnbcTables(d) {
  document.querySelector("#table-msnbc-profiles tbody").innerHTML = d.msnbc_profiles
    .map(
      (r) => `
      <tr>
        <td><strong>${r.profile}</strong></td>
        <td class="num">${r.path_support == null ? "Fallback" : fmtPct(r.path_support)}</td>
        <td class="num">${fmtInt(r.sessions)}</td>
        <td class="num">${fmtPct(r.profile_share)}</td>
      </tr>`
    )
    .join("");
  renderFilteredPaths("msnbc", "");
}

function renderFilteredPaths(kind, query) {
  const rows = kind === "msnbc" ? state.data.msnbc_paths : state.data.retail_paths;
  const q = query.trim().toLowerCase();
  const filtered = q ? rows.filter((r) => r.path.toLowerCase().includes(q)) : rows;
  document.querySelector(`#table-${kind}-paths tbody`).innerHTML = filtered
    .map(
      (r, idx) => `
      <tr>
        <td class="num">${idx + 1}</td>
        <td>${r.path}</td>
        <td class="num">${fmtInt(r.sessions)}</td>
        <td class="num">${fmtPct(r.support)}</td>
      </tr>`
    )
    .join("");
}

function renderRetailTables(d) {
  document.querySelector("#table-retail-geo tbody").innerHTML = d.retail_geography_tests
    .map((r) => {
      let badge = `<span class="badge badge-ns">${r.test_status}</span>`;
      if (r.test_status === "Tested") {
        if (r.bonferroni_significant) badge = `<span class="badge badge-sig">Proven (Bonf. + FDR)</span>`;
        else if (r.fdr_significant) badge = `<span class="badge badge-fdr">Proven (FDR only)</span>`;
        else badge = `<span class="badge badge-ns">Not Significant</span>`;
      }
      const diff = r.poland_minus_other_pp;
      const diffHtml =
        diff == null
          ? "—"
          : `<span class="${diff >= 0 ? "pos" : "neg"}">${diff >= 0 ? "+" : ""}${diff.toFixed(1)} pp</span>`;
      return `
        <tr>
          <td><strong>${r.profile}</strong></td>
          <td class="num">${fmtPct(r.poland_profile_rate)} <small>(${fmtInt(r.poland_sessions)})</small></td>
          <td class="num">${fmtPct(r.other_country_profile_rate)} <small>(${fmtInt(r.other_country_sessions)})</small></td>
          <td class="num">${diffHtml}</td>
          <td class="num">${fmtP(r.p_bonferroni)}</td>
          <td class="num">${fmtP(r.p_fdr_by)}</td>
          <td>${badge}</td>
        </tr>`;
    })
    .join("");
  renderFilteredPaths("retail", "");
}

function renderRegionsView(d) {
  const rows = d.online_shoppers_by_region;
  const maxSess = Math.max(...rows.map((r) => r.sessions), 1);
  const w = 720;
  const h = 180;
  const barW = 48;
  const gap = 24;

  const bars = rows
    .map((r, i) => {
      const x = 34 + i * (barW + gap);
      const bh = (r.sessions / maxSess) * 120;
      const y = 140 - bh;
      return `
        <rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="6" fill="#e86a42" opacity="0.88">
          <title>Region ${r.Region}: ${fmtInt(r.sessions)} visits</title>
        </rect>
        <text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" font-size="10" fill="#374151">${fmtInt(r.sessions)}</text>
        <text x="${x + barW / 2}" y="158" text-anchor="middle" font-size="11" font-weight="600" fill="#6b7280">Reg ${r.Region}</text>`;
    })
    .join("");

  document.getElementById("svg-region-bars").innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Visits by Region Bar Chart">${bars}</svg>`;

  document.querySelector("#table-regions tbody").innerHTML = rows
    .map(
      (r) => `
      <tr>
        <td><strong>Region ${r.Region}</strong></td>
        <td class="num">${fmtInt(r.sessions)}</td>
        <td class="num">${fmtInt(r.visitors_Returning_Visitor)} Returning · ${fmtInt(r.visitors_New_Visitor)} New · ${fmtInt(r.visitors_Other)} Other</td>
        <td class="num">${r.median_administrative_pages}</td>
        <td class="num">${r.median_informational_pages}</td>
        <td class="num">${r.median_product_pages}</td>
      </tr>`
    )
    .join("");
}

function renderCategoryChips() {
  if (!state.data) return;
  const cats = state.data.categories[state.classifierDataset] || [];
  document.getElementById("category-chips").innerHTML = cats
    .map((c) => `<button class="chip" data-cat="${c}">+ ${c}</button>`)
    .join("");
}

function renderSequence() {
  const preview = document.getElementById("sequence-preview");
  const btn = document.getElementById("classify-btn");
  if (state.sequence.length === 0) {
    preview.className = "sequence-preview empty";
    preview.textContent = "Click categories above to build a path...";
    btn.disabled = true;
    return;
  }
  preview.className = "sequence-preview";
  preview.innerHTML = state.sequence
    .map((p, idx) => `${idx > 0 ? "<span>→</span>" : ""}<span class="seq-node">${p}</span>`)
    .join("");
  btn.disabled = false;
}

async function classifyCurrentSession() {
  const minSupport = parseFloat(document.getElementById("min-support").value) / 100;
  const maxProfiles = parseInt(document.getElementById("max-profiles").value, 10);
  const resultBox = document.getElementById("classify-result");
  resultBox.className = "classify-result";
  resultBox.innerHTML = `<p>Finding best matching profile...</p>`;

  try {
    const res = await fetch("/api/classify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        dataset: state.classifierDataset,
        pages: state.sequence,
        min_support: minSupport,
        max_profiles: maxProfiles,
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || "Classification failed.");

    resultBox.innerHTML = `
      <span class="badge badge-sig">${json.profile_id}</span>
      <div class="result-profile">${json.profile_label}</div>
      <div class="result-meta">
        <div class="meta-box">
          <span>Your Path (${json.click_count} clicks)</span>
          <strong>${json.input_sequence}</strong>
        </div>
        <div class="meta-box">
          <span>Visitors in This Group</span>
          <strong>${fmtPct(json.profile_share)}</strong>
        </div>
        <div class="meta-box">
          <span>Path Popularity</span>
          <strong>${json.path_support == null ? "Fallback group" : fmtPct(json.path_support)}</strong>
        </div>
        <div class="meta-box">
          <span>Site Selected</span>
          <strong>${json.dataset === "msnbc" ? "News Site" : "Retail Store"}</strong>
        </div>
      </div>`;
  } catch (err) {
    resultBox.innerHTML = `<div class="error-banner">${err.message}</div>`;
  }
}

// Event Listeners
document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

document.getElementById("run-btn").addEventListener("click", fetchResults);

document.getElementById("export-btn").addEventListener("click", () => {
  if (!state.data) return;
  const blob = new Blob([JSON.stringify(state.data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "navigation_profiling_report.json";
  a.click();
});

document.querySelectorAll(".mini-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".mini-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.donutDataset = btn.dataset.donut;
    if (state.data) renderDonutChart(state.data);
  });
});

document.getElementById("search-msnbc").addEventListener("input", (e) => {
  if (state.data) renderFilteredPaths("msnbc", e.target.value);
});
document.getElementById("search-retail").addEventListener("input", (e) => {
  if (state.data) renderFilteredPaths("retail", e.target.value);
});

document.querySelectorAll(".seg-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.classifierDataset = btn.dataset.dataset;
    state.sequence = [];
    renderCategoryChips();
    renderSequence();
  });
});

document.getElementById("category-chips").addEventListener("click", (e) => {
  const chip = e.target.closest(".chip");
  if (!chip) return;
  state.sequence.push(chip.dataset.cat);
  renderSequence();
});

document.getElementById("clear-seq-btn").addEventListener("click", () => {
  state.sequence = [];
  renderSequence();
});

document.getElementById("classify-btn").addEventListener("click", classifyCurrentSession);

// Initial load
fetchResults();
