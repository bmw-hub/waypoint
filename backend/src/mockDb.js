const { skills, prerequisites, courses, learners, knows, enrollments } = require("../seed/data");

let isMockActive = true;

function isConnected() {
  return true;
}

async function runQuery(cypher, params = {}) {
  // Simple in-memory Cypher emulator / router for fallback mode
  const cleanCypher = cypher.replace(/\s+/g, ' ').trim();

  // 1. Health check
  if (cleanCypher.includes("RETURN 1 AS ok")) {
    return [{ get: () => 1, keys: ["ok"] }];
  }

  // 2. GET /graph edges
  if (cleanCypher.includes("RETURN a.id AS source") && cleanCypher.includes("b.id AS target")) {
    return prerequisites.map(([source, target]) => ({
      get: (key) => (key === "source" ? source : target),
      keys: ["source", "target"],
    }));
  }

  // 3. GET /skills (and /graph nodes)
  if (cleanCypher.includes("MATCH (s:Skill)") && cleanCypher.includes("RETURN s.id AS id")) {
    const sortedSkills = [...skills].sort(
      (a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)
    );
    return sortedSkills.map(s => ({
      get: (key) => s[key],
      keys: ["id", "name", "category"]
    }));
  }

  // 4. GET /learners
  if (cleanCypher.includes("MATCH (l:Learner)") && cleanCypher.includes("ORDER BY l.name")) {
    const sortedLearners = [...learners].sort((a, b) => a.name.localeCompare(b.name));
    return sortedLearners.map(l => {
      const learnerKnows = knows[l.id] || [];
      return {
        get: (key) => {
          if (key === "id") return l.id;
          if (key === "name") return l.name;
          if (key === "role") return l.role;
          if (key === "skillCount") return learnerKnows.length;
        },
        keys: ["id", "name", "role", "skillCount"]
      };
    });
  }

  // 5. GET /learners/:id
  if (cleanCypher.includes("MATCH (l:Learner {id: $id})")) {
    const l = learners.find(x => x.id === params.id);
    if (!l) return [];
    
    const learnerKnows = (knows[l.id] || []).map(([skillId, proficiency]) => {
      const sk = skills.find(s => s.id === skillId);
      return { id: skillId, name: sk ? sk.name : skillId, category: sk ? sk.category : "", proficiency };
    });

    const learnerEnrolled = (enrollments[l.id] || []).map(([courseId, status, progress]) => {
      const crs = courses.find(c => c.id === courseId);
      return { id: courseId, title: crs ? crs.title : courseId, status, progress };
    });

    return [{
      get: (key) => {
        if (key === "id") return l.id;
        if (key === "name") return l.name;
        if (key === "role") return l.role;
        if (key === "known") return learnerKnows;
        if (key === "enrollments") return learnerEnrolled;
      },
      keys: ["id", "name", "role", "known", "enrollments"]
    }];
  }

  // 6. GET /learners/:id/recommend
  if (cleanCypher.includes("MATCH (l:Learner {id: $id})-[:KNOWS]->(known:Skill)")) {
    const learnerKnowsMap = new Set((knows[params.id] || []).map(([sid]) => sid));
    
    // Skill candidate: every prereq is known, but skill itself not known
    const candidates = skills.filter(s => {
      if (learnerKnowsMap.has(s.id)) return false;
      const reqs = prerequisites.filter(([src, tgt]) => tgt === s.id).map(([src]) => src);
      return reqs.every(r => learnerKnowsMap.has(r));
    });

    // Helper to calculate unlocks count (reachability)
    const getUnlocks = (startId) => {
      const visited = new Set();
      const queue = [startId];
      while (queue.length > 0) {
        const curr = queue.shift();
        const downstream = prerequisites.filter(([src]) => src === curr).map(([, tgt]) => tgt);
        for (const d of downstream) {
          if (!visited.has(d)) {
            visited.add(d);
            queue.push(d);
          }
        }
      }
      return visited.size;
    };

    const ranked = candidates.map(c => ({
      id: c.id,
      name: c.name,
      category: c.category,
      unlocks: getUnlocks(c.id)
    })).sort((a, b) => b.unlocks - a.unlocks || a.name.localeCompare(b.name)).slice(0, 6);

    return ranked.map(r => ({
      get: (key) => r[key],
      keys: ["id", "name", "category", "unlocks"]
    }));
  }

  // 7. GET /learners/:id/peers
  if (cleanCypher.includes("MATCH (me:Learner {id: $id})-[:KNOWS]->(s:Skill)<-[:KNOWS]-(peer:Learner)")) {
    const mySkills = new Set((knows[params.id] || []).map(([sid]) => sid));
    const peerResults = [];

    for (const l of learners) {
      if (l.id === params.id) continue;
      const peerSkills = (knows[l.id] || []).map(([sid]) => sid);
      const shared = peerSkills.filter(s => mySkills.has(s)).map(sid => {
        const sk = skills.find(s => s.id === sid);
        return sk ? sk.name : sid;
      });
      if (shared.length > 0) {
        peerResults.push({
          id: l.id,
          name: l.name,
          role: l.role,
          sharedSkills: shared,
          overlap: shared.length
        });
      }
    }

    peerResults.sort((a, b) => b.overlap - a.overlap || a.name.localeCompare(b.name));
    const topPeers = peerResults.slice(0, 5);

    return topPeers.map(p => ({
      get: (key) => p[key],
      keys: ["id", "name", "role", "sharedSkills", "overlap"]
    }));
  }

  // 8. Already known route check
  if (cleanCypher.includes("MATCH (l:Learner {id: $learnerId})-[:KNOWS]->(s:Skill {id: $targetSkillId})")) {
    const learnerKnowsMap = new Set((knows[params.learnerId] || []).map(([sid]) => sid));
    if (learnerKnowsMap.has(params.targetSkillId)) {
      return [{ get: () => params.targetSkillId, keys: ["id"] }];
    }
    return [];
  }

  // 9. GET /route
  if (cleanCypher.includes("MATCH path = (start:Skill)-[:PREREQUISITE_OF*0..6]->(target)")) {
    const learnerKnowsMap = new Set((knows[params.learnerId] || []).map(([sid]) => sid));
    const targetId = params.targetSkillId;

    // Breadth-first search for shortest path backwards from targetId to a known skill or root node
    const graphPrev = {};
    const queue = [targetId];
    const visited = new Set([targetId]);

    let foundStart = null;

    while (queue.length > 0) {
      const curr = queue.shift();
      if (learnerKnowsMap.has(curr)) {
        foundStart = curr;
        break;
      }
      const directPrereqs = prerequisites.filter(([, tgt]) => tgt === curr).map(([src]) => src);
      if (directPrereqs.length === 0) {
        foundStart = curr;
        break;
      }
      for (const p of directPrereqs) {
        if (!visited.has(p)) {
          visited.add(p);
          graphPrev[p] = curr;
          queue.push(p);
        }
      }
    }

    // Reconstruct path
    const pathSteps = [];
    if (foundStart) {
      let curr = foundStart;
      while (curr) {
        const sk = skills.find(s => s.id === curr);
        const teachingCourses = courses.filter(c => c.teaches.includes(curr)).map(c => c.title).slice(0, 2);
        pathSteps.push({
          id: sk.id,
          name: sk.name,
          category: sk.category,
          courseOptions: teachingCourses
        });
        curr = graphPrev[curr];
      }
    }

    return pathSteps.map(step => ({
      get: (key) => step[key],
      keys: ["id", "name", "category", "courseOptions"]
    }));
  }

  // 10. GET /courses
  if (cleanCypher.includes("MATCH (c:Course)")) {
    const sorted = [...courses].sort((a, b) => a.title.localeCompare(b.title));
    return sorted.map((c) => ({
      get: (key) => {
        if (key === "id") return c.id;
        if (key === "title") return c.title;
        if (key === "provider") return c.provider;
        if (key === "level") return c.level;
        if (key === "durationHours") return c.durationHours;
        if (key === "teaches") return (c.teaches || []).map((sid) => {
          const sk = skills.find((s) => s.id === sid);
          return sk ? sk.name : sid;
        });
        if (key === "requires") return (c.requires || []).map((sid) => {
          const sk = skills.find((s) => s.id === sid);
          return sk ? sk.name : sid;
        });
      },
      keys: ["id", "title", "provider", "level", "durationHours", "teaches", "requires"],
    }));
  }

  return [];
}

async function verifyConnection() {
  console.log("[db] In-memory graph engine active (Fallback mode).");
}

module.exports = { isConnected, runQuery, runWrite: runQuery, verifyConnection };
