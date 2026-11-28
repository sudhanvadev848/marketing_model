const state = {
  data: null,
  classifierDataset: "msnbc",
  sequence: [],
};

const fmtInt = (n) => (n == null ? "—" : Number(n).toLocaleString());
const fmtPct = (v, digits = 2) => (v == null ? "—" : `${(Number(v) * 100).toFixed(digits)}%`);
const fmtP = (v) => {
  if (v == null) return "—";
  const num = Number(v);
  if (num < 0.0001) return num.toExponential(2);
  return num.toFixed(4);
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

async function fetchResults() {
  const minSupportPct = parseFloat(document.getElementById("min-support").value);
  const alpha = parseFloat(document.getElementById("alpha").value);
  const maxProfiles = parseInt(document.getElementById("max-profiles").value, 10);

  if (Number.isNaN(minSupportPct) || minSupportPct <= 0 || minSupportPct > 100) {
    showError("Minimum support must be between 0.1% and 100%.");
    return;
  }

  const minSupport = minSupportPct / 100;
  const runBtn = document.getElementById("run-btn");
  runBtn.disabled = true;
  runBtn.textContent = "Running...";
  setStatus("status-loading", "Running Python backend...");
  showError(null);

  try {
    const url = `/api/results?min_support=${minSupport}&alpha=${alpha}&max_profiles=${maxProfiles}`;
    const res = await fetch(url);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || "Failed to load results.");
    state.data = json;
    renderAll();
    setStatus("status-ok", "Connected to Python Backend");
  } catch (err) {
    showError(err.message);
    setStatus("status-error", "Backend Error");
  } finally {
    runBtn.disabled = false;
    runBtn.textContent = "Run Backend Model";
  }
}

function renderAll() {
  const d = state.data;
  if (!d) return;

  // KPIs
  document.getElementById("kpi-msnbc-sessions").textContent = fmtInt(d.summary.msnbc_sessions);
  document.getElementById("kpi-msnbc-paths").textContent = `${fmtInt(d.summary.msnbc_frequent_paths)} frequent paths`;
  document.getElementById("kpi-retail-sessions").textContent = fmtInt(d.summary.retail_sessions);
  document.getElementById("kpi-retail-geo").textContent = `${fmtInt(d.summary.poland_sessions)} Poland · ${fmtInt(d.summary.other_country_sessions)} Other`;
  document.getElementById("kpi-geo-sig").textContent = `${d.summary.bonferroni_significant} / ${d.summary.fdr_significant}`;
  document.getElementById("kpi-geo-sub").textContent = `of ${d.summary.tested_profiles} tested (Bonf. / FDR)`;
  document.getElementById("kpi-online-sessions").textContent = fmtInt(d.summary.online_shoppers_sessions);

  renderCharts(d);
  renderInsights(d);
  renderMsnbcTables(d);
  renderRetailTables(d);
  renderRegionsTable(d);
  renderCategoryChips();
}

function renderCharts(d) {
  // Top 10 MSNBC Paths
  const topPaths = d.msnbc_paths.slice(0, 10);
  const maxSup = Math.max(...topPaths.map((p) => p.support), 0.01);
  const msnbcBox = document.getElementById("chart-msnbc-paths");
  msnbcBox.innerHTML = topPaths
    .map(
      (p) => `
      <div class="bar-row" title="${p.path}: ${fmtInt(p.sessions)} sessions">
        <span class="bar-label">${p.path}</span>
        <div class="bar-track">
          <div class="bar-fill" style="width:${(p.support / maxSup) * 100}%"></div>
        </div>
        <span class="bar-val">${fmtPct(p.support)}</span>
      </div>`
    )
    .join("");

  // Retail Profile Rates (Poland vs Other)
  const geoRows = d.retail_geography_tests;
  const maxRate = Math.max(
    ...geoRows.flatMap((r) => [r.poland_profile_rate || 0, r.other_country_profile_rate || 0]),
    0.01
  );
  const geoBox = document.getElementById("chart-retail-geo");
  geoBox.innerHTML = geoRows
    .map((r) => {
      const pRate = r.poland_profile_rate || 0;
      const oRate = r.other_country_profile_rate || 0;
      const sigMark = r.bonferroni_significant ? " ★" : r.fdr_significant ? " •" : "";
      const diff = r.poland_minus_other_pp;
      const diffTxt = diff == null ? "—" : `${diff >= 0 ? "+" : ""}${diff.toFixed(1)} pp`;
      return `
        <div class="dual-bar-row" title="${r.profile}: Poland ${fmtPct(pRate)} vs Other ${fmtPct(oRate)}">
          <span class="bar-label">${r.profile}${sigMark}</span>
          <div class="dual-tracks">
            <div class="bar-track"><div class="bar-fill fill-poland" style="width:${(pRate / maxRate) * 100}%"></div></div>
            <div class="bar-track"><div class="bar-fill fill-other" style="width:${(oRate / maxRate) * 100}%"></div></div>
          </div>
          <span class="bar-val ${diff >= 0 ? "pos" : "neg"}">${diffTxt}</span>
        </div>`;
    })
    .join("");
}

function renderInsights(d) {
  const topMsnbc = d.msnbc_paths[0];
  const sigRetail = d.retail_geography_tests.filter((r) => r.fdr_significant);
  const topDiff = [...d.retail_geography_tests]
    .filter((r) => r.poland_minus_other_pp != null)
    .sort((a, b) => Math.abs(b.poland_minus_other_pp) - Math.abs(a.poland_minus_other_pp))[0];

  const items = [
    {
      title: "Top News Browsing Path",
      body: topMsnbc
        ? `“${topMsnbc.path}” appears in ${fmtInt(topMsnbc.sessions)} sessions (${fmtPct(topMsnbc.support)} support).`
        : "No paths met the current support threshold.",
    },
    {
      title: "Geography Associations",
      body: `${d.summary.bonferroni_significant} profiles remain significant under Bonferroni and ${sigRetail.length} under Benjamini–Yekutieli FDR (α = ${d.config.alpha}).`,
    },
    {
      title: "Largest Regional Divergence",
      body: topDiff
        ? `“${topDiff.profile}” differs by ${topDiff.poland_minus_other_pp >= 0 ? "+" : ""}${topDiff.poland_minus_other_pp.toFixed(2)} pp between Poland (${fmtPct(topDiff.poland_profile_rate)}) and Other countries (${fmtPct(topDiff.other_country_profile_rate)}).`
        : "Not enough data to compare regions.",
    },
  ];

  document.getElementById("insights-list").innerHTML = items
    .map((it) => `<div class="insight-item"><h3>${it.title}</h3><p>${it.body}</p></div>`)
    .join("");
}

function renderMsnbcTables(d) {
  document.querySelector("#table-msnbc-profiles tbody").innerHTML = d.msnbc_profiles
    .map(
      (r) => `
      <tr>
        <td class="num">${r.profile_id}</td>
        <td>${r.profile}</td>
        <td class="num">${r.path_support == null ? "—" : fmtPct(r.path_support)}</td>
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
  const tbody = document.querySelector(`#table-${kind}-paths tbody`);
  tbody.innerHTML = filtered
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
        if (r.bonferroni_significant) badge = `<span class="badge badge-sig">Bonferroni + FDR</span>`;
        else if (r.fdr_significant) badge = `<span class="badge badge-fdr">FDR Only</span>`;
        else badge = `<span class="badge badge-ns">Not Significant</span>`;
      }
      const diff = r.poland_minus_other_pp;
      const diffHtml =
        diff == null
          ? "—"
          : `<span class="${diff >= 0 ? "pos" : "neg"}">${diff >= 0 ? "+" : ""}${diff.toFixed(2)}</span>`;

      return `
        <tr>
          <td>${r.profile}</td>
          <td class="num">${fmtInt(r.poland_sessions)} (${fmtPct(r.poland_profile_rate, 1)})</td>
          <td class="num">${fmtInt(r.other_country_sessions)} (${fmtPct(r.other_country_profile_rate, 1)})</td>
          <td class="num">${diffHtml}</td>
          <td class="num">${r.chi_square == null ? "—" : r.chi_square.toFixed(2)}</td>
          <td class="num">${fmtP(r.p_raw)}</td>
          <td class="num">${fmtP(r.p_bonferroni)}</td>
          <td class="num">${fmtP(r.p_fdr_by)}</td>
          <td>${badge}</td>
        </tr>`;
    })
    .join("");

  renderFilteredPaths("retail", "");
}

function renderRegionsTable(d) {
  document.querySelector("#table-regions tbody").innerHTML = d.online_shoppers_by_region
    .map((r) => {
      const total = r.sessions || 1;
      const ret = r.visitors_Returning_Visitor || 0;
      const nw = r.visitors_New_Visitor || 0;
      const oth = r.visitors_Other || 0;
      return `
        <tr>
          <td class="num"><strong>Region ${r.Region}</strong></td>
          <td class="num">${fmtInt(r.sessions)}</td>
          <td>
            <div class="stack-wrap">
              <div class="stack-bar">
                <div class="seg-ret" style="width:${(ret / total) * 100}%"></div>
                <div class="seg-new" style="width:${(nw / total) * 100}%"></div>
                <div class="seg-oth" style="width:${(oth / total) * 100}%"></div>
              </div>
              <span class="stack-labels">${fmtInt(ret)} Ret · ${fmtInt(nw)} New · ${fmtInt(oth)} Other</span>
            </div>
          </td>
          <td class="num">${r.median_administrative_pages}</td>
          <td class="num">${r.median_informational_pages}</td>
          <td class="num">${r.median_product_pages}</td>
        </tr>`;
    })
    .join("");
}

function renderCategoryChips() {
  if (!state.data) return;
  const cats = state.data.categories[state.classifierDataset] || [];
  const box = document.getElementById("category-chips");
  box.innerHTML = cats
    .map((c) => `<button class="chip" data-cat="${c}">+ ${c}</button>`)
    .join("");
}

function renderSequence() {
  const preview = document.getElementById("sequence-preview");
  const btn = document.getElementById("classify-btn");
  if (state.sequence.length === 0) {
    preview.className = "sequence-preview empty";
    preview.textContent = "No pages selected yet — click categories above";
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
  resultBox.innerHTML = `<p class="muted">Classifying session...</p>`;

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
      <span class="badge badge-accent">${json.profile_id}</span>
      <div class="result-profile">${json.profile_label}</div>
      <div class="result-meta">
        <div class="meta-box">
          <span>Input Sequence (${json.click_count} clicks)</span>
          <strong>${json.input_sequence}</strong>
        </div>
        <div class="meta-box">
          <span>Profile Population Share</span>
          <strong>${fmtPct(json.profile_share)}</strong>
        </div>
        <div class="meta-box">
          <span>Defining Path Support</span>
          <strong>${json.path_support == null ? "Fallback group" : fmtPct(json.path_support)}</strong>
        </div>
        <div class="meta-box">
          <span>Dataset</span>
          <strong>${json.dataset === "msnbc" ? "MSNBC News" : "Retail Shop"}</strong>
        </div>
      </div>
    `;
  } catch (err) {
    resultBox.innerHTML = `<p class="error-banner">${err.message}</p>`;
  }
}

// Event Listeners
document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => {
      t.classList.remove("active");
      t.setAttribute("aria-selected", "false");
    });
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    tab.classList.add("active");
    tab.setAttribute("aria-selected", "true");
    document.getElementById(`tab-${tab.dataset.tab}`).classList.add("active");
  });
});

document.getElementById("run-btn").addEventListener("click", fetchResults);
document.getElementById("reset-btn").addEventListener("click", () => {
  document.getElementById("min-support").value = "0.5";
  document.getElementById("alpha").value = "0.05";
  document.getElementById("max-profiles").value = "10";
  fetchResults();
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
