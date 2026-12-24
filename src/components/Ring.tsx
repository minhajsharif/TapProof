// The signed bytes as a punched ring: one column per byte, one hole per bit that is set.
// It moves when the bytes change and when it is dragged, and is still otherwise.

import { useEffect, useRef } from "react";
import type { SignedBytes } from "../bytes";

const COLUMNS = 139;
const TAU = Math.PI * 2;
const WAVE = 700;
const TURN = 1400;
const COLORS = { still: "143,214,255", changed: "255,92,96" };

interface Scene {
  data: SignedBytes | undefined;
  before: Uint8Array | undefined;
  angle: number;
  from: number;
  to: number;
  start: number;
}

export function Ring({ data }: { data: SignedBytes | undefined }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene>({ data: undefined, before: undefined, angle: -1.2, from: -1.2, to: 0, start: 0 });
  const wake = useRef<() => void>(() => {});

  useEffect(() => {
    const element = canvas.current!;
    const context = element.getContext("2d");
    if (context === null) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let drag: { x: number; angle: number } | undefined;

    const draw = (now: number) => {
      frame = 0;
      const s = scene.current;
      const elapsed = still.matches ? Infinity : now - s.start;
      if (drag === undefined) {
        const p = Math.min(1, elapsed / TURN);
        s.angle = s.from + (s.to - s.from) * (1 - (1 - p) ** 4);
      }
      paint(context, element, s, elapsed);
      if (elapsed < TURN + 100) frame = requestAnimationFrame(draw);
    };
    const request = () => {
      if (frame === 0) frame = requestAnimationFrame(draw);
    };
    wake.current = request;

    const resize = new ResizeObserver(() => {
      const ratio = Math.min(devicePixelRatio, 2);
      element.width = Math.round(element.clientWidth * ratio);
      element.height = Math.round(element.clientHeight * ratio);
      request();
    });
    resize.observe(element);

    const down = (event: PointerEvent) => {
      drag = { x: event.clientX, angle: scene.current.angle };
      element.setPointerCapture(event.pointerId);
    };
    const move = (event: PointerEvent) => {
      if (drag === undefined) return;
      const s = scene.current;
      s.angle = s.from = s.to = drag.angle + ((event.clientX - drag.x) / element.clientWidth) * 4;
      request();
    };
    const up = () => {
      drag = undefined;
    };
    element.addEventListener("pointerdown", down);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", up);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      element.removeEventListener("pointerdown", down);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
    };
  }, []);

  useEffect(() => {
    const s = scene.current;
    s.before = s.data?.bytes;
    s.data = data;
    s.from = s.angle;
    s.to = nearest(facing(data), s.angle);
    s.start = performance.now();
    wake.current();
  }, [data]);

  const label =
    data === undefined
      ? "No signed bytes to show"
      : `The ${data.bytes.length} signed bytes, drawn as holes in a ring. ${data.changedCount} of them changed.`;
  return <canvas ref={canvas} className="ring" role="img" aria-label={label} />;
}

/** The turn that brings the changed bytes to the front, or the body hash when nothing changed. */
function facing(data: SignedBytes | undefined): number {
  const first = data?.changed.indexOf(true) ?? -1;
  const middle = data === undefined || first === -1 ? 115 : (first + data.changed.lastIndexOf(true)) / 2;
  return (-middle / COLUMNS) * TAU;
}

const nearest = (angle: number, to: number) => angle + Math.round((to - angle) / TAU) * TAU;

function paint(g: CanvasRenderingContext2D, element: HTMLCanvasElement, s: Scene, elapsed: number) {
  const { width: w, height: h } = element;
  g.clearRect(0, 0, w, h);
  const size = Math.min(w / 3, h / 2);
  const middle = h * 0.42;
  const tall = 0.27;
  /** Projects a point on a cylinder of the given radius, seen slightly from above. */
  const project = (angle: number, y: number, radius = 1) => {
    const depth = Math.cos(angle) * radius;
    const near = 3.4 / (3.4 - depth);
    return { x: w / 2 + Math.sin(angle) * radius * size * near, y: middle + (depth * 0.2 - y) * size * near, near };
  };
  const loop = (y: number, radius: number, from = 0, to = TAU) => {
    for (let i = 0; i <= 72; i++) {
      const { x, y: top } = project(from + ((to - from) * i) / 72, y, radius);
      if (i === 0) g.moveTo(x, top);
      else g.lineTo(x, top);
    }
  };
  const lineWidth = Math.max(1, size / 130);

  // Backdrop: thin arcs behind, a plinth below.
  g.lineWidth = lineWidth;
  for (let i = 0; i < 4; i++) {
    g.strokeStyle = `rgba(${COLORS.still},${0.2 - i * 0.04})`;
    g.beginPath();
    g.arc(w / 2, middle, size * (1.02 + i * 0.16), Math.PI * (1.12 + 0.05 * (i % 2)), Math.PI * (1.86 - 0.07 * (i % 3)));
    g.stroke();
  }
  for (const [y, radius, alpha] of [[-0.42, 1.25, 0.25], [-0.36, 1.1, 0.45]] as const) {
    g.beginPath();
    loop(y, radius);
    g.fillStyle = "rgba(10,24,52,.55)";
    g.fill();
    g.strokeStyle = `rgba(${COLORS.still},${alpha})`;
    g.stroke();
  }

  const column = (index: number) => {
    const { data, before } = s;
    if (data === undefined) return undefined;
    const isChanged = data.changed[index]!;
    const arrived = elapsed > 250 + (index / COLUMNS) * WAVE;
    return { byte: (isChanged && !arrived ? before?.[index] : undefined) ?? data.bytes[index]!, red: isChanged && arrived };
  };
  /** Draws the holes of one side. Each color is one path, which keeps a frame cheap. */
  const holes = (front: boolean) => {
    const sides = [false, true].map((red) => ({ red, rays: new Path2D(), halos: new Path2D(), dots: new Path2D() }));
    const oval = (path: Path2D, x: number, y: number, rx: number, ry: number) => {
      path.moveTo(x + rx, y);
      path.ellipse(x, y, rx, ry, 0, 0, TAU);
    };
    for (let i = 0; i < COLUMNS; i++) {
      const angle = s.angle + ((i + 0.5) / COLUMNS) * TAU;
      const face = Math.cos(angle);
      // The eye is close, so slightly less than half of the ring faces it.
      if (front ? face < 0.3 : face > 0.2) continue;
      const c = column(i);
      if (c === undefined) continue;
      const paths = sides[c.red ? 1 : 0]!;
      for (let bit = 0; bit < 8; bit++) {
        if (((c.byte >> (7 - bit)) & 1) === 0) continue;
        const y = tall * (1 - (2 * (bit + 0.75 + (bit > 4 ? 0.5 : 0))) / 9);
        const p = project(angle, y);
        const radius = size * 0.0165 * p.near;
        const narrow = Math.max(0.25, Math.abs(face));
        oval(paths.dots, p.x, p.y, radius * narrow, radius);
        if (!front) continue;
        oval(paths.halos, p.x, p.y, radius * 1.8 * narrow, radius * 1.8);
        const far = project(angle, y * 1.5, 1.45);
        paths.rays.moveTo(p.x, p.y);
        paths.rays.lineTo(far.x, far.y);
      }
    }
    if (front) {
      for (const { red, rays, halos } of sides) {
        const color = red ? COLORS.changed : COLORS.still;
        const fade = g.createRadialGradient(w / 2, middle, size * 0.3, w / 2, middle, size * 1.15);
        fade.addColorStop(0, `rgba(${color},.26)`);
        fade.addColorStop(1, `rgba(${color},0)`);
        g.strokeStyle = fade;
        g.lineWidth = size * 0.03;
        g.stroke(rays);
        g.fillStyle = `rgba(${color},.28)`;
        g.fill(halos);
      }
    }
    for (const { red, dots } of sides) {
      const far = `rgba(${red ? COLORS.changed : COLORS.still},.3)`;
      g.fillStyle = front ? (red ? "#ff6467" : "#dcf3ff") : far;
      g.fill(dots);
    }
  };

  // Inside of the far wall, then the light in the middle.
  g.beginPath();
  loop(tall, 1);
  g.fillStyle = "rgba(14,34,74,.75)";
  g.fill();
  holes(false);
  if (s.data !== undefined) {
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    glow.addColorStop(0, `rgba(${COLORS.still},.6)`);
    glow.addColorStop(0.4, `rgba(${COLORS.still},.2)`);
    glow.addColorStop(1, `rgba(${COLORS.still},0)`);
    g.save();
    g.translate(w / 2, middle - tall * size);
    g.scale(size * 0.16, size * 0.62);
    g.fillStyle = glow;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }

  // Near wall. Its outline runs between the points where the ring turns away from the eye.
  const edge = Math.acos(1 / 3.4);
  g.beginPath();
  loop(tall, 1, -edge, edge);
  for (let i = 0; i <= 72; i++) {
    const p = project(edge - (2 * edge * i) / 72, -tall);
    g.lineTo(p.x, p.y);
  }
  g.closePath();
  const wall = g.createLinearGradient(w / 2 - size, 0, w / 2 + size, 0);
  wall.addColorStop(0, "#1d3a66");
  wall.addColorStop(0.25, "#0a1732");
  wall.addColorStop(0.75, "#0a1732");
  wall.addColorStop(1, "#1d3a66");
  g.fillStyle = wall;
  g.fill();
  holes(true);
  g.lineWidth = lineWidth * 1.6;
  g.strokeStyle = `rgba(${COLORS.still},.8)`;
  g.beginPath();
  loop(tall, 1);
  g.stroke();
  g.beginPath();
  loop(-tall, 1, -edge, edge);
  g.stroke();
}
