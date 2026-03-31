import { useState, useEffect, useRef } from "react";

const CW = 680, CH = 400;
const HIST_N = 40;   // 2s @ 20fps
const PRED_N = 60;   // 3s @ 20fps
const SR = 58;       // social radius px

const C = {
  bg: "#030912", grid: "#080f1e", road: "#060d1a",
  mark: "rgba(255,255,255,0.055)", cw: "rgba(255,255,255,0.10)",
  ped: "#00e4bc", cyc: "#f5a723",
  hp: (a) => `rgba(0,228,188,${a})`, hc: (a) => `rgba(245,167,35,${a})`,
  sf: "rgba(50,170,255,0.045)", sr: "rgba(50,170,255,0.22)",
  m1: "#00e4bc", m2: "#9b8bf4", m3: "#f04060",
  gt: "rgba(255,255,255,0.18)",
};

const PATHS = {
  0: [{ x: -20, y: 183 }, { x: 720, y: 183 }],
  1: [{ x: 720, y: 197 }, { x: -20, y: 197 }],
  2: [{ x: 720, y: 178 }, { x: -20, y: 178 }],
  3: [{ x: -20, y: 298 }, { x: 720, y: 298 }],
  4: [{ x: 720, y: 312 }, { x: -20, y: 312 }],
  5: [{ x: 213, y: -20 }, { x: 213, y: 420 }],
  6: [{ x: 227, y: 420 }, { x: 227, y: -20 }],
  7: [{ x: 453, y: -20 }, { x: 453, y: 420 }],
};

const DEFS = [
  { id: 0, type: "ped", pi: 0, t: 0.07, spd: 1.30, nf: 0.18 },
  { id: 1, type: "ped", pi: 1, t: 0.40, spd: 1.10, nf: 0.15 },
  { id: 2, type: "cyc", pi: 2, t: 0.68, spd: 2.85, nf: 0.06 },
  { id: 3, type: "ped", pi: 3, t: 0.22, spd: 1.20, nf: 0.16 },
  { id: 4, type: "cyc", pi: 4, t: 0.78, spd: 3.00, nf: 0.05 },
  { id: 5, type: "ped", pi: 5, t: 0.33, spd: 1.15, nf: 0.19 },
  { id: 6, type: "ped", pi: 6, t: 0.57, spd: 1.00, nf: 0.17 },
  { id: 7, type: "cyc", pi: 7, t: 0.28, spd: 2.55, nf: 0.07 },
];

function pDir(path) {
  const dx = path[1].x - path[0].x, dy = path[1].y - path[0].y;
  const l = Math.sqrt(dx * dx + dy * dy);
  return { dx: dx / l, dy: dy / l, len: l };
}
function pPos(path, t) {
  return { x: path[0].x + (path[1].x - path[0].x) * t, y: path[0].y + (path[1].y - path[0].y) * t };
}

function mkAgent(d) {
  const pos = pPos(PATHS[d.pi], d.t);
  const dir = pDir(PATHS[d.pi]);
  return {
    ...d, x: pos.x, y: pos.y,
    vx: dir.dx * d.spd, vy: dir.dy * d.spd,
    history: Array.from({ length: HIST_N }, () => ({ x: pos.x, y: pos.y })),
    ph: Math.random() * Math.PI * 2,
  };
}

function noise(ph, frame) {
  const t = frame * 0.05;
  return Math.sin(ph + t * 2.1) * Math.cos(ph * 1.3 + t * 1.7);
}

function stepAgents(agents, frame) {
  return agents.map((a) => {
    const path = PATHS[a.pi];
    const dir = pDir(path);
    const tvx = dir.dx * a.spd, tvy = dir.dy * a.spd;

    let sfx = 0, sfy = 0;
    for (const b of agents) {
      if (b.id === a.id) continue;
      const dx = a.x - b.x, dy = a.y - b.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < SR && d > 0.5) {
        const f = Math.pow((SR - d) / SR, 1.6) * 4.5;
        sfx += (dx / d) * f; sfy += (dy / d) * f;
      }
    }

    const nx = noise(a.ph, frame) * a.nf;
    const ny = noise(a.ph + 1.57, frame) * a.nf;
    const blend = 0.12;
    const vx = (tvx + sfx * 0.28 + nx) * (1 - blend) + a.vx * blend;
    const vy = (tvy + sfy * 0.28 + ny) * (1 - blend) + a.vy * blend;

    let nx2 = a.x + vx, ny2 = a.y + vy;
    if (nx2 < -50 || nx2 > CW + 50 || ny2 < -50 || ny2 > CH + 50) {
      const s = pPos(path, 0); nx2 = s.x; ny2 = s.y;
    }

    return { ...a, x: nx2, y: ny2, vx, vy, history: [...a.history.slice(1), { x: a.x, y: a.y }] };
  });
}

function predict(agent) {
  function makeMode(angleDeg, decel) {
    const pts = [], angleRad = (angleDeg * Math.PI) / 180;
    let x = agent.x, y = agent.y, vx = agent.vx, vy = agent.vy;
    const rampEnd = PRED_N * 0.35;
    for (let i = 0; i < PRED_N; i++) {
      if (i < rampEnd && angleDeg !== 0) {
        const alpha = (i / rampEnd) * 0.07;
        const c = Math.cos(alpha), s = Math.sin(angleRad > 0 ? alpha : -alpha);
        const nvx = vx * c - vy * s, nvy = vx * s + vy * c;
        vx = vx * 0.92 + nvx * 0.08; vy = vy * 0.92 + nvy * 0.08;
      }
      const spd = Math.sqrt(vx * vx + vy * vy) || 1;
      const tSpd = Math.sqrt(agent.vx ** 2 + agent.vy ** 2) * Math.pow(decel, i / PRED_N);
      vx = (vx / spd) * tSpd; vy = (vy / spd) * tSpd;
      x += vx; y += vy;
      pts.push({ x, y });
    }
    return pts;
  }
  return [
    { pts: makeMode(0, 1.00),   prob: 0.62, color: C.m1, label: "Straight · 62%"      },
    { pts: makeMode(18, 0.97),  prob: 0.24, color: C.m2, label: "Social-avoid · 24%"  },
    { pts: makeMode(-15, 0.96), prob: 0.14, color: C.m3, label: "Decelerate · 14%"    },
  ];
}

function groundTruth(agent) {
  const dir = pDir(PATHS[agent.pi]);
  const pts = []; let x = agent.x, y = agent.y;
  for (let i = 0; i < PRED_N; i++) {
    x += dir.dx * agent.spd; y += dir.dy * agent.spd; pts.push({ x, y });
  }
  return pts;
}

function calcADE(pred, gt) {
  const n = Math.min(pred.length, gt.length);
  let s = 0;
  for (let i = 0; i < n; i++) s += Math.sqrt((pred[i].x - gt[i].x) ** 2 + (pred[i].y - gt[i].y) ** 2);
  return (s / n) * 0.05;
}
function calcFDE(pred, gt) {
  const n = Math.min(pred.length, gt.length) - 1;
  return Math.sqrt((pred[n].x - gt[n].x) ** 2 + (pred[n].y - gt[n].y) ** 2) * 0.05;
}

// ── Drawing ──────────────────────────────────────────────────────────────────

function drawBg(ctx) {
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, CW, CH);
  ctx.strokeStyle = C.grid; ctx.lineWidth = 0.5;
  for (let x = 0; x <= CW; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, CH); ctx.stroke(); }
  for (let y = 0; y <= CH; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(CW, y); ctx.stroke(); }
}

function drawRoads(ctx) {
  ctx.fillStyle = C.road;
  ctx.fillRect(0, 163, CW, 56);   // H1
  ctx.fillRect(0, 273, CW, 56);   // H2
  ctx.fillRect(190, 0, 56, CH);   // V1
  ctx.fillRect(430, 0, 56, CH);   // V2

  ctx.setLineDash([14, 9]); ctx.strokeStyle = C.mark; ctx.lineWidth = 1.5;
  [[0, 191, CW, 191], [0, 301, CW, 301], [218, 0, 218, CH], [458, 0, 458, CH]].forEach(([x1, y1, x2, y2]) => {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  });
  ctx.setLineDash([]);

  ctx.fillStyle = C.cw;
  const vRoads = [190, 430], hRoads = [163, 219, 273, 329];
  vRoads.forEach((vx) => {
    for (let i = 0; i < 5; i++) {
      ctx.fillRect(vx, hRoads[0] - 22 + i * 6, 56, 4);
      ctx.fillRect(vx, hRoads[1] + 2 + i * 6, 56, 4);
      ctx.fillRect(vx, hRoads[2] - 22 + i * 6, 56, 4);
      ctx.fillRect(vx, hRoads[3] + 2 + i * 6, 56, 4);
    }
    for (let i = 0; i < 5; i++) {
      ctx.fillRect(vx - 14, hRoads[0] + i * 6, 4, 56);
      ctx.fillRect(vx + 56, hRoads[0] + i * 6, 4, 56);
      ctx.fillRect(vx - 14, hRoads[2] + i * 6, 4, 56);
      ctx.fillRect(vx + 56, hRoads[2] + i * 6, 4, 56);
    }
  });
}

function drawSocial(ctx, agents) {
  agents.forEach((a) => {
    ctx.beginPath(); ctx.arc(a.x, a.y, SR, 0, Math.PI * 2);
    ctx.fillStyle = C.sf; ctx.fill();
    ctx.setLineDash([3, 4]); ctx.strokeStyle = C.sr; ctx.lineWidth = 0.5; ctx.stroke();
    ctx.setLineDash([]);
  });
}

function drawHistory(ctx, a, sel) {
  const h = a.history;
  for (let i = 1; i < h.length; i++) {
    const al = (i / h.length) * (sel ? 0.75 : 0.22);
    const w = (i / h.length) * (sel ? 2.5 : 0.9);
    ctx.beginPath(); ctx.moveTo(h[i - 1].x, h[i - 1].y); ctx.lineTo(h[i].x, h[i].y);
    ctx.strokeStyle = a.type === "ped" ? C.hp(al.toFixed(2)) : C.hc(al.toFixed(2));
    ctx.lineWidth = w; ctx.stroke();
  }
}

function drawGT(ctx, pts) {
  if (!pts || pts.length < 2) return;
  ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
  pts.forEach((p) => ctx.lineTo(p.x, p.y));
  ctx.strokeStyle = C.gt; ctx.lineWidth = 1; ctx.setLineDash([3, 5]); ctx.stroke(); ctx.setLineDash([]);
}

function drawModes(ctx, modes) {
  modes.forEach((m, mi) => {
    const { pts, color, prob } = m;
    if (!pts || pts.length < 2) return;
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    pts.forEach((p) => ctx.lineTo(p.x, p.y));
    const ha = Math.round(Math.min(1, prob * 1.4) * 255).toString(16).padStart(2, "0");
    ctx.strokeStyle = color + ha; ctx.lineWidth = mi === 0 ? 2.2 : 1.3;
    ctx.setLineDash(mi === 0 ? [] : [6, 4]); ctx.stroke(); ctx.setLineDash([]);
    const lp = pts[pts.length - 1];
    ctx.beginPath(); ctx.arc(lp.x, lp.y, mi === 0 ? 4.5 : 3, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.globalAlpha = Math.min(1, prob * 1.5); ctx.fill(); ctx.globalAlpha = 1;
  });
}

function drawAgent(ctx, a, sel) {
  const r = a.type === "cyc" ? 7.5 : 5.5;
  const col = a.type === "ped" ? C.ped : C.cyc;
  const spd = Math.sqrt(a.vx ** 2 + a.vy ** 2) || 1;
  const ux = a.vx / spd, uy = a.vy / spd;

  if (sel) {
    ctx.beginPath(); ctx.arc(a.x, a.y, r + 7, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,255,255,0.38)"; ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.beginPath(); ctx.arc(a.x, a.y, r, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
  ctx.beginPath(); ctx.moveTo(a.x + ux * r, a.y + uy * r); ctx.lineTo(a.x + ux * (r + 7), a.y + uy * (r + 7));
  ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = sel ? "#fff" : "rgba(255,255,255,0.55)";
  ctx.font = "500 8.5px monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(a.type === "ped" ? "P" : "C", a.x, a.y);
}

function drawInputWindow(ctx, a) {
  if (!a) return;
  const h = a.history;
  [{ i: 0, lbl: "t−2s" }, { i: Math.floor(HIST_N / 2), lbl: "t−1s" }].forEach(({ i, lbl }) => {
    const p = h[i];
    ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,228,188,0.5)"; ctx.fill();
    ctx.fillStyle = "rgba(180,200,220,0.4)"; ctx.font = "8.5px monospace";
    ctx.textAlign = "left"; ctx.textBaseline = "bottom"; ctx.fillText(lbl, p.x + 5, p.y - 2);
  });
}

function drawLegend(ctx) {
  const items = [
    { col: C.m1, dash: false, lbl: "Mode 1·62%" },
    { col: C.m2, dash: true,  lbl: "Mode 2·24%" },
    { col: C.m3, dash: true,  lbl: "Mode 3·14%" },
    { col: C.gt, dash: true,  lbl: "Ground truth" },
    { col: C.hp(0.5), dash: false, lbl: "History" },
  ];
  let lx = 8;
  ctx.font = "8.5px monospace"; ctx.textBaseline = "middle";
  items.forEach(({ col, dash, lbl }) => {
    ctx.setLineDash(dash ? [4, 3] : []); ctx.strokeStyle = col; ctx.lineWidth = dash ? 1 : 2;
    ctx.beginPath(); ctx.moveTo(lx, CH - 10); ctx.lineTo(lx + 16, CH - 10); ctx.stroke();
    ctx.setLineDash([]); ctx.fillStyle = "rgba(180,200,215,0.45)"; ctx.textAlign = "left";
    ctx.fillText(lbl, lx + 19, CH - 10); lx += ctx.measureText(lbl).width + 38;
  });
}

// ── React Component ───────────────────────────────────────────────────────────

export default function TrajPredictor() {
  const canvasRef = useRef(null);
  const simRef = useRef({ agents: DEFS.map(mkAgent), frame: 0, selId: 0, showSocial: true, running: true });
  const [running, setRunning] = useState(true);
  const [selId, setSelId] = useState(0);
  const [showSocial, setShowSocial] = useState(true);
  const [model, setModel] = useState("Social-LSTM");
  const [metrics, setMetrics] = useState({ ade: 0.38, fde: 0.71, minAde: 0.22 });
  const animRef = useRef(null);

  useEffect(() => { simRef.current.selId = selId; }, [selId]);
  useEffect(() => { simRef.current.showSocial = showSocial; }, [showSocial]);
  useEffect(() => { simRef.current.running = running; }, [running]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    let tick = 0;

    function loop() {
      const sim = simRef.current;
      if (sim.running) { sim.agents = stepAgents(sim.agents, sim.frame); sim.frame++; }

      const sel = sim.agents.find((a) => a.id === sim.selId) || sim.agents[0];
      const modes = predict(sel);
      const gt = groundTruth(sel);

      tick++;
      if (tick % 12 === 0) {
        const adeV = calcADE(modes[0].pts, gt);
        const fdeV = calcFDE(modes[0].pts, gt);
        const minAde = Math.min(...modes.map((m) => calcADE(m.pts, gt)));
        setMetrics({ ade: adeV, fde: fdeV, minAde });
      }

      drawBg(ctx);
      drawRoads(ctx);
      if (sim.showSocial) drawSocial(ctx, sim.agents);
      sim.agents.forEach((a) => drawHistory(ctx, a, a.id === sim.selId));
      drawGT(ctx, gt);
      drawModes(ctx, modes);
      drawInputWindow(ctx, sel);
      sim.agents.forEach((a) => drawAgent(ctx, a, a.id === sim.selId));
      drawLegend(ctx);
      for (let y = 0; y < CH; y += 4) { ctx.fillStyle = "rgba(0,0,0,0.022)"; ctx.fillRect(0, y, CW, 1); }

      animRef.current = requestAnimationFrame(loop);
    }
    animRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animRef.current);
  }, []);

  const sel = simRef.current.agents.find((a) => a.id === selId) || simRef.current.agents[0];
  const selSpd = ((Math.sqrt(sel.vx ** 2 + sel.vy ** 2)) * 0.8).toFixed(2);

  const PIPELINE = {
    "Social-LSTM":   [["Input","(x,y,vx,vy) × 40 steps","info"],["LSTM Encoder","2 layers · h=128 · dropout 0.1",""],["Social Pool","Occupancy grid 3×3 neighbors",""],["Goal Cond","Attention over goal set",""],["GMM Decoder","K=3 modes · NLL loss","success"]],
    "Social-GRU":    [["Input","(x,y,vx,vy) × 40 steps","info"],["GRU Encoder","2 layers · h=128 · bidirectional",""],["Social Pool","Soft attention over neighbors",""],["Goal Cond","Endpoint heatmap sampling",""],["GMM Decoder","K=3 modes · NLL loss","success"]],
    "Transformer-SP":[["Input","Patch embed + pos encoding","info"],["Transformer","6 heads · d=256 · 4 layers",""],["Social Pool","Cross-agent attention",""],["Goal Cond","Waypoint prediction head",""],["Traj Decoder","K=3 CVAE modes","success"]],
    "Goal-SAR":      [["Input","(x,y,vx,vy) × 40 steps","info"],["GRU + CNN","Scene context encoding",""],["Social Pool","Relative coord pooling",""],["SAR Module","Semantic attraction–repulsion",""],["Multipath Dec","K=3 · mADE optimized","success"]],
  };

  const pipeline = PIPELINE[model] || PIPELINE["Social-LSTM"];

  return (
    <div style={{ fontFamily: "var(--font-mono)", background: "var(--color-background-primary)", borderRadius: "var(--border-radius-lg)", border: "0.5px solid var(--color-border-tertiary)", overflow: "hidden" }}>

      {/* ── Header ── */}
      <div style={{ padding: "10px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "0.5px solid var(--color-border-tertiary)" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
          <span style={{ fontSize: 13, fontWeight: 500, color: "var(--color-text-primary)", letterSpacing: "0.06em" }}>INTENT & TRAJECTORY PREDICTION</span>
          <span style={{ fontSize: 11, color: "var(--color-text-tertiary)" }}>L4 Urban Env · AV Stack Module</span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ width: 7, height: 7, borderRadius: "50%", background: "#00e090" }} />
          <span style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>{running ? "SIMULATING" : "PAUSED"}</span>
        </div>
      </div>

      {/* ── Canvas ── */}
      <div style={{ lineHeight: 0, cursor: "crosshair" }}>
        <canvas ref={canvasRef} width={CW} height={CH} style={{ width: "100%", display: "block" }}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const sx = CW / rect.width;
            const mx = (e.clientX - rect.left) * sx, my = (e.clientY - rect.top) * sx;
            let best = null, bestD = 999;
            simRef.current.agents.forEach((a) => {
              const d = Math.sqrt((a.x - mx) ** 2 + (a.y - my) ** 2);
              if (d < bestD) { bestD = d; best = a.id; }
            });
            if (bestD < 42) setSelId(best);
          }}
        />
      </div>

      {/* ── Bottom panels ── */}
      <div style={{ borderTop: "0.5px solid var(--color-border-tertiary)", display: "grid", gridTemplateColumns: "1fr 1fr 1fr" }}>

        {/* Agent panel */}
        <div style={{ padding: "12px 14px", borderRight: "0.5px solid var(--color-border-tertiary)" }}>
          <div style={{ fontSize: 10, color: "var(--color-text-tertiary)", letterSpacing: "0.07em", marginBottom: 8 }}>AGENTS · click canvas to select</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
            {DEFS.map((a) => (
              <button key={a.id} onClick={() => setSelId(a.id)}
                style={{ width: 22, height: 22, borderRadius: 4, cursor: "pointer", fontSize: 9, padding: 0,
                  border: a.id === selId ? `1.5px solid ${a.type === "ped" ? "#00e4bc" : "#f5a723"}` : "0.5px solid var(--color-border-tertiary)",
                  background: a.id === selId ? "var(--color-background-secondary)" : "transparent",
                  color: a.type === "ped" ? "#00e4bc" : "#f5a723", fontFamily: "monospace" }}>
                {a.id}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 11, color: "var(--color-text-secondary)", lineHeight: 2.0 }}>
            <div>type: <span style={{ color: sel.type === "ped" ? "#00e4bc" : "#f5a723" }}>{sel.type === "ped" ? "Pedestrian" : "Cyclist"} #{sel.id}</span></div>
            <div>speed: <span style={{ color: "var(--color-text-primary)" }}>{selSpd} m/s</span></div>
            <div>input: <span style={{ color: "var(--color-text-primary)" }}>2s history (40 pts)</span></div>
            <div>horizon: <span style={{ color: "var(--color-text-primary)" }}>3s prediction</span></div>
          </div>
          <div style={{ display: "flex", gap: 5, marginTop: 8 }}>
            <button onClick={() => setRunning((r) => !r)}
              style={{ flex: 1, fontSize: 10, padding: "4px 0", borderRadius: 3, border: "0.5px solid var(--color-border-tertiary)", background: "transparent", color: "var(--color-text-primary)", cursor: "pointer", fontFamily: "monospace" }}>
              {running ? "⏸ Pause" : "▶ Play"}
            </button>
            <button onClick={() => setShowSocial((s) => !s)}
              style={{ flex: 1, fontSize: 10, padding: "4px 0", borderRadius: 3, border: "0.5px solid var(--color-border-tertiary)", background: showSocial ? "var(--color-background-secondary)" : "transparent", color: "var(--color-text-primary)", cursor: "pointer", fontFamily: "monospace" }}>
              Social {showSocial ? "●" : "○"}
            </button>
          </div>
        </div>

        {/* Metrics panel */}
        <div style={{ padding: "12px 14px", borderRight: "0.5px solid var(--color-border-tertiary)" }}>
          <div style={{ fontSize: 10, color: "var(--color-text-tertiary)", letterSpacing: "0.07em", marginBottom: 8 }}>EVALUATION METRICS</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 5, marginBottom: 10 }}>
            {[{ l: "ADE", v: metrics.ade.toFixed(3), u: "m", c: "#00e4bc" }, { l: "FDE", v: metrics.fde.toFixed(3), u: "m", c: "#f5a723" }, { l: "minADE", v: metrics.minAde.toFixed(3), u: "m", c: "#9b8bf4" }].map(({ l, v, u, c }) => (
              <div key={l} style={{ background: "var(--color-background-secondary)", borderRadius: "var(--border-radius-md)", padding: "6px 8px", textAlign: "center" }}>
                <div style={{ fontSize: 9, color: "var(--color-text-tertiary)" }}>{l}</div>
                <div style={{ fontSize: 18, fontWeight: 500, color: c, lineHeight: 1.1 }}>{v}</div>
                <div style={{ fontSize: 9, color: "var(--color-text-tertiary)" }}>{u}</div>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 10, color: "var(--color-text-tertiary)", marginBottom: 5 }}>multi-modal outputs</div>
          {[{ c: "#00e4bc", p: 0.62, l: "Straight" }, { c: "#9b8bf4", p: 0.24, l: "Social-avoid" }, { c: "#f04060", p: 0.14, l: "Decelerate" }].map(({ c, p, l }) => (
            <div key={l} style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 3 }}>
              <div style={{ width: 8, height: 8, borderRadius: 2, background: c, flexShrink: 0 }} />
              <span style={{ fontSize: 10, color: "var(--color-text-secondary)", width: 70, flexShrink: 0 }}>{l}</span>
              <div style={{ flex: 1, height: 3, background: "var(--color-background-secondary)", borderRadius: 2, overflow: "hidden" }}>
                <div style={{ width: `${p * 100}%`, height: "100%", background: c, borderRadius: 2 }} />
              </div>
              <span style={{ fontSize: 10, color: c, width: 28, textAlign: "right" }}>{Math.round(p * 100)}%</span>
            </div>
          ))}
          <div style={{ marginTop: 8, padding: "5px 8px", background: "var(--color-background-secondary)", borderRadius: 4 }}>
            <span style={{ fontSize: 9, color: "var(--color-text-tertiary)" }}>ADE = avg L2 over 3s horizon · FDE = L2 at t+3s · minADE = best-of-K</span>
          </div>
        </div>

        {/* Model pipeline */}
        <div style={{ padding: "12px 14px" }}>
          <div style={{ fontSize: 10, color: "var(--color-text-tertiary)", letterSpacing: "0.07em", marginBottom: 8 }}>MODEL ARCHITECTURE</div>
          <select value={model} onChange={(e) => setModel(e.target.value)}
            style={{ width: "100%", fontSize: 10, padding: "4px 6px", borderRadius: 4, marginBottom: 10, border: "0.5px solid var(--color-border-tertiary)", background: "var(--color-background-secondary)", color: "var(--color-text-primary)", fontFamily: "monospace" }}>
            <option>Social-LSTM</option>
            <option>Social-GRU</option>
            <option>Transformer-SP</option>
            <option>Goal-SAR</option>
          </select>
          {pipeline.map(([name, desc, variant], i, arr) => (
            <div key={name} style={{ display: "flex", flexDirection: "column", alignItems: "stretch" }}>
              <div style={{
                background: variant === "info" ? "var(--color-background-info)" : variant === "success" ? "var(--color-background-success)" : "var(--color-background-secondary)",
                border: "0.5px solid var(--color-border-tertiary)", borderRadius: 4, padding: "4px 8px",
              }}>
                <div style={{ fontSize: 10, fontWeight: 500, color: variant === "info" ? "var(--color-text-info)" : variant === "success" ? "var(--color-text-success)" : "var(--color-text-primary)" }}>{name}</div>
                <div style={{ fontSize: 9, color: "var(--color-text-tertiary)" }}>{desc}</div>
              </div>
              {i < arr.length - 1 && (
                <div style={{ width: 1, height: 7, background: "var(--color-border-tertiary)", margin: "0 auto", display: "flex", alignItems: "center", justifyContent: "center" }} />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
