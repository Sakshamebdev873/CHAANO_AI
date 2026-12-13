"use client";

import { useRef, useState, type CSSProperties } from "react";

// 100 slots per layer, one slot = five leads. The three hot slots stay lit on every layer.
const HOT = [23, 57, 81];
const ORDER = Array.from({ length: 100 }, (_, i) => i)
  .filter((i) => !HOT.includes(i))
  .map((i) => [i, (Math.sin(i * 12.9898) * 43758.5453) % 1] as const)
  .sort((a, b) => a[1] - b[1])
  .map(([i]) => i);

const KEEP = [100, 62, 30, 3];
const DEPTH = [210, 70, -70, -210];
const PANES = KEEP.map((n, k) => {
  const lit = new Set([...HOT, ...ORDER.slice(0, Math.max(0, n - 3))]);
  return { z: DEPTH[k], delay: 200 + k * 160, last: k === KEEP.length - 1, lit };
});

// Leads falling in from above. Most are caught by a middle layer; every fifth one makes it to the bottom.
const DROPS = Array.from({ length: 16 }, (_, i) => {
  const stop = i % 5 === 0 ? -210 : i % 2 ? 70 : -70;
  return {
    x: Math.round(Math.sin(i * 7.31) * 110),
    y: Math.round(Math.cos(i * 4.17) * 110),
    stop,
    duration: 2.8 + (i % 4) * 0.35,
    delay: i * 0.42,
  };
});

const LABELS = [
  ["Layer 1", "500 leads in, from forms and Excel", 22],
  ["Layer 2", "Every one chatted in Hinglish", 41],
  ["Layer 3", "Junk and duplicates parked, rest scored", 60],
  ["Out", "15 hot, card sent to your rep", 79],
] as const;

/** chhaano as a sieve: four glass layers in 3D, leads falling through, 15 reaching the bottom. Tilts with the mouse. */
export function Sieve3D() {
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const frame = useRef(0);

  return (
    <div
      className="sieve"
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse") return;
        const r = e.currentTarget.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * 2 - 1;
        const y = ((e.clientY - r.top) / r.height) * 2 - 1;
        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(() => setTilt({ x, y }));
      }}
      onPointerLeave={() => {
        cancelAnimationFrame(frame.current);
        setTilt({ x: 0, y: 0 });
      }}
    >
      <div className="sieve-stage" aria-hidden="true">
        <div className="sieve-rot" style={{ transform: `rotateX(${58 + tilt.y * 8}deg) rotateZ(${-38 + tilt.x * 12}deg)` }}>
          <div className="sieve-sway">
            {PANES.map((p) => (
              <div
                key={p.z}
                className={p.last ? "pane pane-out" : "pane"}
                style={{ "--z": `${p.z}px`, animationDelay: `${p.delay}ms` } as CSSProperties}
              >
                {Array.from({ length: 100 }, (_, i) => (
                  <span key={i} className={p.lit.has(i) ? (p.last ? "d on hot" : "d on") : "d"} />
                ))}
              </div>
            ))}
            {DROPS.map((d, i) => (
              <span
                key={i}
                className={d.stop === -210 ? "drop hot" : "drop"}
                style={
                  {
                    left: d.x,
                    top: d.y,
                    "--z1": `${d.stop}px`,
                    animationDuration: `${d.duration}s`,
                    animationDelay: `${d.delay}s`,
                  } as CSSProperties
                }
              />
            ))}
          </div>
        </div>
      </div>
      <ol className="sieve-labels">
        {LABELS.map(([k, v, top], i) => (
          <li key={k} className="in" style={{ "--top": `${top}%`, "--d": `${600 + i * 160}ms` } as CSSProperties}>
            <p>{k}</p>
            <p>{v}</p>
          </li>
        ))}
      </ol>
      <p className="sieve-note">Illustrative: one dot is five leads. Move the mouse to tilt.</p>
    </div>
  );
}
