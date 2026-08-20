const API = "/api";

const CATEGORY_COLORS = {
  Foundations: "#E8A33D",
  Frontend: "#4FA3A0",
  Backend: "#C97B6D",
  Data: "#8FB39B",
  ML: "#B08BD9",
  DevOps: "#5C9CD6",
  Architecture: "#D9C25A",
};
const colorFor = (category) => CATEGORY_COLORS[category] || "#93A79A";

const state = {
  skills: [],
  courses: [],
  knownIds: new Set(),
  routeIds: new Set(),
  routeEdgeKeys: new Set(),
  categoryFilter: "all",
  graph: null,
};

async function api(path) {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.message || `Request failed (${res.status})`);
  }
  return res.json();
}

function nodeId(n) {
  return typeof n === "object" ? n.id : n;
}

function edgeKey(link) {
  return `${nodeId(link.source)}->${nodeId(link.target)}`;
}

// ---------- connection status ----------
async function checkHealth() {
  const el = document.getElementById("conn-status");
  try {
    const health = await api("/health");
    if (health.mode === "local") {
      el.textContent = "trail conditions: clear · local map";
    } else {
      el.textContent = "trail conditions: clear · CognoDB";
    }
    el.dataset.state = "ok";
  } catch (err) {
    el.textContent = "trail conditions: database unreachable";
    el.dataset.state = "down";
  }
}

function applyGraphHighlights() {
  if (!state.graph) return;
  const { node, link } = state.graph;
  const cat = state.categoryFilter;

  link
    .attr("stroke-opacity", (d) => {
      if (cat !== "all") {
        const srcCat = typeof d.source === "object" ? d.source.category : null;
        const tgtCat = typeof d.target === "object" ? d.target.category : null;
        if (srcCat && tgtCat && srcCat !== cat && tgtCat !== cat) return 0.06;
      }
      return state.routeEdgeKeys.has(edgeKey(d)) ? 0.95 : 0.28;
    })
    .attr("stroke", (d) => (state.routeEdgeKeys.has(edgeKey(d)) ? "#F5A623" : "#D9CDB4"))
    .attr("stroke-width", (d) => (state.routeEdgeKeys.has(edgeKey(d)) ? 2.2 : 1));

  node.attr("opacity", (d) => (cat === "all" || d.category === cat ? 1 : 0.22));

  node
    .select("circle")
    .attr("r", (d) => {
      if (state.routeIds.has(d.id)) return 12;
      if (state.knownIds.has(d.id)) return 11;
      return 9;
    })
    .attr("stroke", (d) => {
      if (state.routeIds.has(d.id)) return "#F5A623";
      if (state.knownIds.has(d.id)) return "#4FA3A0";
      return "#0F1B16";
    })
    .attr("stroke-width", (d) => (state.routeIds.has(d.id) || state.knownIds.has(d.id) ? 2.5 : 1.5));
}

function selectSummit(skillId, chartImmediately = false) {
  const skillSelect = document.getElementById("skill-select");
  if (![...skillSelect.options].some((o) => o.value === skillId)) return;
  skillSelect.value = skillId;
  if (chartImmediately && document.getElementById("learner-select").value) {
    document.getElementById("route-form").requestSubmit();
  }
}

function renderCategoryFilters(categories) {
  const el = document.getElementById("map-filters");
  const chips = ["all", ...categories]
    .map((cat) => {
      const label = cat === "all" ? "All trails" : cat;
      const active = state.categoryFilter === cat ? "active" : "";
      return `<button type="button" class="filter-chip ${active}" data-category="${cat}">${label}</button>`;
    })
    .join("");
  el.innerHTML = chips;
  el.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.categoryFilter = btn.dataset.category;
      el.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === btn));
      applyGraphHighlights();
    });
  });
}

// ---------- trail map (force-directed graph) ----------
async function renderGraph() {
  const loading = document.getElementById("graph-loading");
  const empty = document.getElementById("graph-empty");
  const svgEl = document.getElementById("graph-svg");
  const legendEl = document.getElementById("legend");

  let data;
  try {
    data = await api("/graph");
  } catch (err) {
    loading.hidden = true;
    empty.hidden = false;
    empty.querySelector("p").textContent = err.message;
    return;
  }

  loading.hidden = true;
  if (!data.nodes || data.nodes.length === 0) {
    empty.hidden = false;
    empty.querySelector("p").textContent = "No skills seeded yet. Run the seed script.";
    return;
  }
  svgEl.hidden = false;

  const width = svgEl.clientWidth || 900;
  const height = 480;
  const svg = d3.select(svgEl).attr("viewBox", [0, 0, width, height]);
  const g = svg.append("g");

  svg.call(
    d3.zoom().scaleExtent([0.4, 2.5]).on("zoom", (event) => g.attr("transform", event.transform))
  );

  const nodes = data.nodes.map((d) => ({ ...d }));
  const links = data.edges.map((d) => ({ source: d.source, target: d.target }));

  const sim = d3
    .forceSimulation(nodes)
    .force("link", d3.forceLink(links).id((d) => d.id).distance(70).strength(0.5))
    .force("charge", d3.forceManyBody().strength(-160))
    .force("center", d3.forceCenter(width / 2, height / 2))
    .force("collide", d3.forceCollide(22));

  g.append("defs")
    .append("marker")
    .attr("id", "arrow")
    .attr("viewBox", "0 -4 8 8")
    .attr("refX", 16)
    .attr("refY", 0)
    .attr("markerWidth", 6)
    .attr("markerHeight", 6)
    .attr("orient", "auto")
    .append("path")
    .attr("d", "M0,-4L8,0L0,4")
    .attr("fill", "#D9CDB466");

  const link = g
    .append("g")
    .selectAll("line")
    .data(links)
    .join("line")
    .attr("stroke", "#D9CDB4")
    .attr("stroke-opacity", 0.28)
    .attr("stroke-dasharray", "3 3")
    .attr("marker-end", "url(#arrow)");

  const node = g
    .append("g")
    .selectAll("g")
    .data(nodes)
    .join("g")
    .style("cursor", "pointer")
    .call(
      d3
        .drag()
        .on("start", (event, d) => {
          if (!event.active) sim.alphaTarget(0.2).restart();
          d.fx = d.x;
          d.fy = d.y;
        })
        .on("drag", (event, d) => {
          d.fx = event.x;
          d.fy = event.y;
        })
        .on("end", (event, d) => {
          if (!event.active) sim.alphaTarget(0);
          d.fx = null;
          d.fy = null;
        })
    )
    .on("click", (event, d) => {
      event.stopPropagation();
      selectSummit(d.id);
    });

  node
    .append("circle")
    .attr("r", 9)
    .attr("fill", (d) => colorFor(d.category))
    .attr("stroke", "#0F1B16")
    .attr("stroke-width", 1.5);

  node.append("title").text((d) => `${d.name} (${d.category}) — click to set as summit`);

  node
    .append("text")
    .text((d) => d.name)
    .attr("x", 12)
    .attr("y", 4)
    .attr("fill", "#F1EFE6")
    .attr("font-size", 10)
    .attr("font-family", "Inter, sans-serif")
    .attr("pointer-events", "none");

  sim.on("tick", () => {
    link
      .attr("x1", (d) => d.source.x)
      .attr("y1", (d) => d.source.y)
      .attr("x2", (d) => d.target.x)
      .attr("y2", (d) => d.target.y);
    node.attr("transform", (d) => `translate(${d.x},${d.y})`);
  });

  const categories = [...new Set(nodes.map((n) => n.category))].sort();
  legendEl.innerHTML = categories
    .map(
      (cat) =>
        `<li><span class="swatch" style="background:${colorFor(cat)}"></span>${cat}</li>`
    )
    .join("");

  state.graph = { node, link, nodes, links };
  renderCategoryFilters(categories);
  applyGraphHighlights();
}

function fillSkillSelect(filter = "") {
  const skillSelect = document.getElementById("skill-select");
  const previous = skillSelect.value;
  const q = filter.trim().toLowerCase();
  const grouped = new Map();
  state.skills.forEach((s) => {
    if (q && !s.name.toLowerCase().includes(q) && !s.category.toLowerCase().includes(q)) return;
    if (!grouped.has(s.category)) grouped.set(s.category, []);
    grouped.get(s.category).push(s);
  });

  skillSelect.innerHTML = `<option value="" disabled>Choose a skill&hellip;</option>`;
  for (const [category, items] of grouped) {
    const group = document.createElement("optgroup");
    group.label = category;
    items.forEach((s) => {
      const opt = document.createElement("option");
      opt.value = s.id;
      opt.textContent = s.name;
      group.appendChild(opt);
    });
    skillSelect.appendChild(group);
  }

  if (previous && [...skillSelect.options].some((o) => o.value === previous)) {
    skillSelect.value = previous;
  }
}

// ---------- selectors ----------
async function populateSelectors() {
  const [learners, skills, courses] = await Promise.all([
    api("/learners"),
    api("/skills"),
    api("/courses"),
  ]);
  state.skills = skills;
  state.courses = courses;

  const learnerSelect = document.getElementById("learner-select");
  learners.forEach((l) => {
    const opt = document.createElement("option");
    opt.value = l.id;
    opt.textContent = `${l.name} — ${l.role} (${l.skillCount} skills)`;
    learnerSelect.appendChild(opt);
  });

  fillSkillSelect();
  document.getElementById("skill-search").addEventListener("input", (e) => {
    fillSkillSelect(e.target.value);
  });

  learnerSelect.addEventListener("change", () => {
    if (learnerSelect.value) onLearnerChange(learnerSelect.value);
  });

  renderCourseCatalog();
  document.getElementById("course-search").addEventListener("input", renderCourseCatalog);
  document.getElementById("course-level").addEventListener("change", renderCourseCatalog);
}

function onLearnerChange(learnerId) {
  loadLearnerDetail(learnerId);
  loadRecommendations(learnerId);
  loadPeers(learnerId);
  api(`/learners/${learnerId}`)
    .then((learner) => {
      state.knownIds = new Set(learner.known.filter((k) => k.id).map((k) => k.id));
      applyGraphHighlights();
    })
    .catch(() => {});
}

function hoursForStep(step) {
  const title = step.courseOptions?.[0];
  if (!title) return 0;
  const course = state.courses.find((c) => c.title === title);
  return course?.durationHours || 0;
}

// ---------- route planner ----------
async function handleRouteSubmit(event) {
  event.preventDefault();
  const learnerId = document.getElementById("learner-select").value;
  const targetSkillId = document.getElementById("skill-select").value;
  const resultEl = document.getElementById("route-result");
  resultEl.innerHTML = `<p class="route-hint">Charting the trail&hellip;</p>`;

  try {
    const learnerKnown = await api(`/learners/${learnerId}`);
    const knownIds = new Set(learnerKnown.known.filter((k) => k.id).map((k) => k.id));
    state.knownIds = knownIds;

    const data = await api(`/route?learnerId=${learnerId}&targetSkillId=${targetSkillId}`);

    if (data.alreadyKnown) {
      state.routeIds = new Set();
      state.routeEdgeKeys = new Set();
      applyGraphHighlights();
      resultEl.innerHTML = `<div class="already-there">This hiker has already reached that summit. Try a further-out destination.</div>`;
      return;
    }
    if (!data.steps || data.steps.length === 0) {
      state.routeIds = new Set();
      state.routeEdgeKeys = new Set();
      applyGraphHighlights();
      resultEl.innerHTML = `<p class="route-hint">No route found — this skill may have no prerequisite path from what the hiker already knows.</p>`;
      return;
    }

    state.routeIds = new Set(data.steps.map((s) => s.id));
    state.routeEdgeKeys = new Set();
    for (let i = 0; i < data.steps.length - 1; i += 1) {
      state.routeEdgeKeys.add(`${data.steps[i].id}->${data.steps[i + 1].id}`);
    }
    applyGraphHighlights();

    const gaps = data.steps.filter((s) => !knownIds.has(s.id));
    const hours = gaps.reduce((sum, step) => sum + hoursForStep(step), 0);

    const items = data.steps
      .map((step, i) => {
        const known = knownIds.has(step.id);
        const hrs = hoursForStep(step);
        const courses = step.courseOptions?.length
          ? `<p class="waypoint-courses">Courses: ${step.courseOptions.join(", ")}${hrs ? ` · ~${hrs}h` : ""}</p>`
          : "";
        return `<li data-index="${i + 1}" class="${known ? "known" : ""}">
          <span class="waypoint-name">${step.name}</span>
          <span class="waypoint-category">${step.category}</span>
          ${known ? '<p class="waypoint-courses">Already known</p>' : courses}
        </li>`;
      })
      .join("");
    resultEl.innerHTML = `
      <p class="route-summary">
        <span><strong>${data.steps.length}</strong> waypoints</span>
        <span><strong>${gaps.length}</strong> still to learn</span>
        <span>~<strong>${hours}</strong> hours of suggested coursework</span>
      </p>
      <ol class="trail">${items}</ol>`;
  } catch (err) {
    resultEl.innerHTML = `<p class="route-hint">Couldn't chart a route: ${err.message}</p>`;
  }
}

// ---------- recommendations ----------
async function loadRecommendations(learnerId) {
  const list = document.getElementById("recommend-list");
  list.innerHTML = `<li class="card-empty">Looking ahead on the trail&hellip;</li>`;
  try {
    const recs = await api(`/learners/${learnerId}/recommend`);
    if (recs.length === 0) {
      list.innerHTML = `<li class="card-empty">No new ground to break yet.</li>`;
      return;
    }
    list.innerHTML = recs
      .map(
        (r) => `<li class="card-action" data-skill-id="${r.id}" tabindex="0">
          <div class="card-title">${r.name}</div>
          <div class="card-meta">${r.category} &middot; unlocks ${r.unlocks} further skill${r.unlocks === 1 ? "" : "s"}</div>
          <div class="card-action-hint">Click to chart this summit</div>
        </li>`
      )
      .join("");
    list.querySelectorAll("[data-skill-id]").forEach((el) => {
      const go = () => selectSummit(el.dataset.skillId, true);
      el.addEventListener("click", go);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          go();
        }
      });
    });
  } catch (err) {
    list.innerHTML = `<li class="card-empty">${err.message}</li>`;
  }
}

// ---------- peers ----------
async function loadPeers(learnerId) {
  const list = document.getElementById("peers-list");
  list.innerHTML = `<li class="card-empty">Scouting nearby trails&hellip;</li>`;
  try {
    const peers = await api(`/learners/${learnerId}/peers`);
    if (peers.length === 0) {
      list.innerHTML = `<li class="card-empty">No overlapping trails yet.</li>`;
      return;
    }
    list.innerHTML = peers
      .map(
        (p) => `<li class="card-action" data-learner-id="${p.id}" tabindex="0">
          <div class="card-title">${p.name}</div>
          <div class="card-meta">${p.role} &middot; shares ${p.overlap} skill${p.overlap === 1 ? "" : "s"}: ${p.sharedSkills.slice(0, 3).join(", ")}${p.sharedSkills.length > 3 ? "…" : ""}</div>
          <div class="card-action-hint">Click to switch hiker</div>
        </li>`
      )
      .join("");
    list.querySelectorAll("[data-learner-id]").forEach((el) => {
      const go = () => {
        const select = document.getElementById("learner-select");
        select.value = el.dataset.learnerId;
        onLearnerChange(el.dataset.learnerId);
      };
      el.addEventListener("click", go);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          go();
        }
      });
    });
  } catch (err) {
    list.innerHTML = `<li class="card-empty">${err.message}</li>`;
  }
}

// ---------- learner detail ----------
async function loadLearnerDetail(learnerId) {
  const el = document.getElementById("learner-detail");
  el.innerHTML = `<p class="route-hint">Loading profile&hellip;</p>`;
  try {
    const learner = await api(`/learners/${learnerId}`);
    const known = learner.known.filter((k) => k.id);
    const enrolled = learner.enrollments.filter((e) => e.id);

    const skillChips = known.length
      ? known
          .map(
            (k) =>
              `<span class="skill-chip proficiency-${k.proficiency}">${k.name} &middot; ${k.proficiency}</span>`
          )
          .join("")
      : `<span class="card-empty">No skills logged yet.</span>`;

    const enrollmentRows = enrolled.length
      ? enrolled
          .map(
            (e) => `<li>
              <div class="card-title">${e.title}</div>
              <div class="card-meta">${e.status} &middot; ${e.progress}% complete</div>
              <div class="progress-track" aria-hidden="true"><div class="progress-fill" style="width:${Number(e.progress) || 0}%"></div></div>
            </li>`
          )
          .join("")
      : `<li class="card-empty">Not enrolled in anything right now.</li>`;

    el.innerHTML = `
      <div>
        <h3 style="margin:0 0 8px;font-family:var(--font-display);font-size:16px;">${learner.name} &mdash; ${learner.role}</h3>
        <div class="skill-chip-row">${skillChips}</div>
      </div>
      <div>
        <h3 style="margin:0 0 8px;font-family:var(--font-display);font-size:16px;">In progress</h3>
        <ul class="card-list">${enrollmentRows}</ul>
      </div>
    `;
  } catch (err) {
    el.innerHTML = `<p class="route-hint">${err.message}</p>`;
  }
}

function renderCourseCatalog() {
  const list = document.getElementById("course-list");
  const q = document.getElementById("course-search").value.trim().toLowerCase();
  const level = document.getElementById("course-level").value;
  const filtered = state.courses.filter((c) => {
    if (level && c.level !== level) return false;
    if (!q) return true;
    const hay = [c.title, c.provider, c.level, ...(c.teaches || []), ...(c.requires || [])]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });

  if (filtered.length === 0) {
    list.innerHTML = `<li class="card-empty">No courses match that filter.</li>`;
    return;
  }

  list.innerHTML = filtered
    .map(
      (c) => `<li>
        <div class="course-level">${c.level} · ${c.durationHours}h</div>
        <div class="card-title">${c.title}</div>
        <div class="card-meta">${c.provider}</div>
        <div class="card-meta">Teaches: ${(c.teaches || []).filter(Boolean).join(", ") || "—"}</div>
      </li>`
    )
    .join("");
}

// ---------- boot ----------
async function init() {
  checkHealth();
  renderGraph();
  try {
    await populateSelectors();
  } catch (err) {
    console.error("Failed to populate selectors:", err);
  }
  document.getElementById("route-form").addEventListener("submit", handleRouteSubmit);
}

init();
