"use client";

import { useEffect, useRef } from "react";

// The scene is painted at a quarter of the size and scaled up, which is what makes it soft.
const SCENE_SCALE = 0.25;
// Each rib shows its own slice of the scene, magnified and nudged sideways: that break between ribs is the "fractal" look.
const MAGNIFY = 1.35;
const NUDGE = [0, 9, -6, 4, -9];

/**
 * Black-and-white fractal glass: a sweeping band of light and two drifting glows, seen through vertical ribs.
 * Fills its positioned parent. The light follows the mouse over the parent. Pauses off screen, holds still for
 * reduced motion.
 */
export function FractalGlass({ intensity = 0.9, phase = 0 }: { intensity?: number; phase?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const host = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    const scene = document.createElement("canvas");
    const sx = scene.getContext("2d");
    const rib = document.createElement("canvas");
    const rx = rib.getContext("2d");
    if (!canvas || !host || !ctx || !sx || !rx) return;

    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ptr = { x: 0, y: 0, sx: 0, sy: 0, on: false, k: 0 };
    let w = 0;
    let h = 0;
    let dpr = 1;
    let ribW = 26;
    let shade: CanvasPattern | null = null;
    let t = phase;
    let last = performance.now();
    let raf = 0;
    let visible = false;

    const glow = (x: number, y: number, r: number, a: number) => {
      const g = sx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,255,255,${a})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      sx.fillStyle = g;
      sx.fillRect(x - r, y - r, r * 2, r * 2);
    };

    const paintScene = () => {
      const sw = scene.width;
      const sh = scene.height;
      const m = Math.max(sw, sh);
      const a = intensity;
      sx.setTransform(1, 0, 0, 1, 0, 0);
      sx.clearRect(0, 0, sw, sh);
      sx.save();
      sx.translate(sw * (0.5 + 0.2 * Math.sin(t * 0.21)), sh * (0.5 + 0.18 * Math.sin(t * 0.17 + 1)));
      sx.rotate(-0.55 + 0.2 * Math.sin(t * 0.13));
      const bh = sh * 0.42;
      const band = sx.createLinearGradient(0, -bh / 2, 0, bh / 2);
      band.addColorStop(0, "rgba(255,255,255,0)");
      band.addColorStop(0.3, `rgba(255,255,255,${0.2 * a})`);
      band.addColorStop(0.5, `rgba(255,255,255,${0.65 * a})`);
      band.addColorStop(0.7, `rgba(255,255,255,${0.2 * a})`);
      band.addColorStop(1, "rgba(255,255,255,0)");
      sx.fillStyle = band;
      sx.fillRect(-sw * 1.5, -bh / 2, sw * 3, bh);
      sx.restore();
      glow(sw * (0.78 + 0.12 * Math.sin(t * 0.19)), sh * (0.75 + 0.15 * Math.cos(t * 0.23)), m * 0.35, 0.38 * a);
      glow(sw * (0.15 + 0.15 * Math.sin(t * 0.27 + 2)), sh * (0.15 + 0.12 * Math.cos(t * 0.31)), m * 0.28, 0.22 * a);
      if (ptr.k > 0.01) glow(ptr.sx * SCENE_SCALE, ptr.sy * SCENE_SCALE, m * 0.12, 0.45 * ptr.k * a);
    };

    const draw = () => {
      if (w === 0 || h === 0) return;
      paintScene();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#050505";
      ctx.fillRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      const slice = (ribW * SCENE_SCALE) / MAGNIFY;
      const count = Math.ceil(w / ribW) + 1;
      for (let i = 0; i < count; i++) {
        const centre = ((i + 0.5) * ribW + NUDGE[i % NUDGE.length]) * SCENE_SCALE;
        const src = Math.min(scene.width - slice, Math.max(0, centre - slice / 2));
        ctx.drawImage(scene, src, 0, slice, scene.height, i * ribW, 0, ribW + 0.5, h);
      }
      if (shade) {
        ctx.fillStyle = shade;
        ctx.fillRect(0, 0, w, h);
      }
      const v = ctx.createRadialGradient(w * 0.45, h * 0.45, Math.min(w, h) * 0.2, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
      v.addColorStop(0, "rgba(0,0,0,.15)");
      v.addColorStop(1, "rgba(0,0,0,.6)");
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, w, h);
    };

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      w = r.width;
      h = r.height;
      dpr = Math.min(1.5, devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      scene.width = Math.max(8, Math.ceil(w * SCENE_SCALE));
      scene.height = Math.max(8, Math.ceil(h * SCENE_SCALE));
      ribW = w < 700 ? 20 : 26;
      rib.width = ribW;
      rib.height = 1;
      const g = rx.createLinearGradient(0, 0, ribW, 0);
      g.addColorStop(0, "rgba(0,0,0,.5)");
      g.addColorStop(0.38, "rgba(0,0,0,0)");
      g.addColorStop(0.78, "rgba(255,255,255,.07)");
      g.addColorStop(0.95, "rgba(255,255,255,.2)");
      g.addColorStop(1, "rgba(0,0,0,.35)");
      rx.clearRect(0, 0, ribW, 1);
      rx.fillStyle = g;
      rx.fillRect(0, 0, ribW, 1);
      shade = ctx.createPattern(rib, "repeat");
      draw();
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!reduce) t += dt;
      ptr.k += ((ptr.on ? 1 : 0) - ptr.k) * Math.min(1, dt * 5);
      ptr.sx += (ptr.x - ptr.sx) * Math.min(1, dt * 9);
      ptr.sy += (ptr.y - ptr.sy) * Math.min(1, dt * 9);
      draw();
      if (visible && (!reduce || ptr.on || ptr.k > 0.01)) raf = requestAnimationFrame(frame);
    };
    const start = () => {
      if (!raf && visible) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = canvas.getBoundingClientRect();
      ptr.x = e.clientX - r.left;
      ptr.y = e.clientY - r.top;
      if (!ptr.on) {
        ptr.sx = ptr.x;
        ptr.sy = ptr.y;
      }
      ptr.on = true;
      start();
    };
    const onLeave = () => {
      ptr.on = false;
    };

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
    });
    const ro = new ResizeObserver(resize);
    io.observe(canvas);
    ro.observe(canvas);
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerleave", onLeave);
    resize();

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
    };
  }, [intensity, phase]);

  return <canvas ref={ref} className="fx" aria-hidden="true" />;
}
