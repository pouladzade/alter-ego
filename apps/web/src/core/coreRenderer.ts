import { generateCortexGeometry } from '../components/cortexGeometry';
import type { CoreMood } from '../components/cortexState';
import { FRAGMENT_SHADER, MOODS, VERTEX_SHADER } from './coreShader';
import { getVoiceLevel } from './voiceActivity';

export interface CoreOptions {
  /** Draw the 96-point mesh around the sphere (the large core). */
  mesh: boolean;
  /** Upper limit of the device pixel ratio. */
  maxRatio: number;
}

type Rgb = [number, number, number];

interface Mesh {
  points: ReadonlyArray<readonly [number, number, number]>;
  edges: ReadonlyArray<readonly [number, number]>;
}

let meshCache: Mesh | null = null;

/** The board's 96 points and their three-nearest-neighbour edges, with the pole on the y axis. */
function meshData(): Mesh {
  if (meshCache) return meshCache;
  const geometry = generateCortexGeometry();
  const points: Array<readonly [number, number, number]> = [];
  for (const vertex of geometry.vertices) {
    points[vertex.id] = [vertex.world[0], vertex.world[2], vertex.world[1]];
  }
  meshCache = { points, edges: geometry.edges.map((edge) => [edge.a.id, edge.b.id] as const) };
  return meshCache;
}

/* ------------------------------ colours ------------------------------ */

const colourCache = new Map<string, Rgb>();

/** Forget cached token colours; call when the theme or the contrast changes. */
export function invalidatePalette(): void {
  colourCache.clear();
}

function parseColour(value: string): Rgb {
  const text = value.trim();
  if (text.startsWith('#')) {
    const hex = text.length === 4 ? [...text.slice(1)].map((c) => c + c).join('') : text.slice(1);
    const parts = [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
    if (parts.every((p) => Number.isFinite(p)))
      return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
  }
  const found = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(text);
  if (found) return [Number(found[1]) / 255, Number(found[2]) / 255, Number(found[3]) / 255];
  return [0.5, 0.5, 0.5];
}

/** A design token as 0..1 channels. */
function tokenColour(name: string): Rgb {
  const cached = colourCache.get(name);
  if (cached) return cached;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name);
  const parsed = parseColour(value);
  colourCache.set(name, parsed);
  return parsed;
}

function css(colour: Rgb, alpha: number): string {
  return `rgb(${colour.map((q) => Math.round(q * 255)).join(' ')} / ${alpha})`;
}

/* ------------------------------ renderer ----------------------------- */

interface Uniforms {
  res: WebGLUniformLocation | null;
  ph: WebGLUniformLocation | null;
  level: WebGLUniformLocation | null;
  energy: WebGLUniformLocation | null;
  swirl: WebGLUniformLocation | null;
  light: WebGLUniformLocation | null;
  cA: WebGLUniformLocation | null;
  cB: WebGLUniformLocation | null;
  cField: WebGLUniformLocation | null;
}

interface Spark {
  edge: number;
  t: number;
}

const reducedMotion =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

function calm(): boolean {
  return reducedMotion?.matches ?? false;
}

function highContrast(): boolean {
  return document.documentElement.dataset['contrast'] === 'high';
}

/**
 * One living core: a fluid WebGL sphere with an optional mesh on a second
 * canvas. With reduced motion it draws a single still frame per state; with
 * high contrast, without WebGL or after a lost context it draws the mesh only.
 */
export class CoreRenderer {
  private readonly gl: HTMLCanvasElement;
  private readonly flat: HTMLCanvasElement;
  private ctx: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private uniforms: Uniforms | null = null;
  private mood: CoreMood = 'ready';
  private phase = 3;
  private sparks: Spark[] = [];
  private visible = true;
  private disposed = false;
  private readonly now = {
    energy: 0.2,
    speed: 0.4,
    amp: 0.02,
    mesh: 0.3,
    swirl: 0,
    level: 0,
    a: [0, 0, 0] as Rgb,
    b: [0, 0, 0] as Rgb,
  };
  private readonly observers: Array<{ disconnect(): void }> = [];
  private readonly onLost = (event: Event): void => {
    event.preventDefault();
    this.releaseGl(false);
    this.redrawStill();
  };
  private readonly onRestored = (): void => {
    this.initGl();
    this.redrawStill();
  };

  constructor(
    private readonly host: HTMLElement,
    private readonly options: CoreOptions,
  ) {
    this.gl = host.appendChild(document.createElement('canvas'));
    this.flat = host.appendChild(document.createElement('canvas'));
    this.gl.addEventListener('webglcontextlost', this.onLost);
    this.gl.addEventListener('webglcontextrestored', this.onRestored);
    this.initGl();
    const startA = tokenColour(MOODS.ready.a);
    const startB = tokenColour(MOODS.ready.b);
    this.now.a = [...startA];
    this.now.b = [...startB];
    if (typeof IntersectionObserver === 'function') {
      const io = new IntersectionObserver((entries) => {
        const last = entries[entries.length - 1];
        if (!last) return;
        this.visible = last.isIntersecting;
        wake();
      });
      io.observe(host);
      this.observers.push(io);
    }
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(() => this.redrawStill());
      ro.observe(host);
      this.observers.push(ro);
    }
    cores.add(this);
    wake();
    this.redrawStill();
  }

  /** True while the sphere is drawn by WebGL. */
  get hasWebgl(): boolean {
    return this.ctx !== null;
  }

  /** True when the core should be drawn on the next frame. */
  get active(): boolean {
    return this.visible && !this.disposed;
  }

  get quiet(): boolean {
    return this.mood === 'ready' || this.mood === 'needs' || this.mood === 'offline';
  }

  setMood(mood: CoreMood): void {
    if (this.mood === mood) return;
    this.mood = mood;
    if (calm()) this.settle();
    wake();
  }

  /** The theme or the contrast changed. */
  restyle(): void {
    this.redrawStill();
  }

  private initGl(): void {
    if (this.ctx) return;
    const gl = this.gl.getContext('webgl', {
      premultipliedAlpha: true,
      alpha: true,
      antialias: false,
    });
    if (!gl || gl.isContextLost()) return;
    try {
      const compile = (type: number, source: string): WebGLShader => {
        const shader = gl.createShader(type);
        if (!shader) throw new Error('no shader');
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('shader failed');
        return shader;
      };
      const program = gl.createProgram();
      gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SHADER));
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
      gl.linkProgram(program);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const location = gl.getAttribLocation(program, 'p');
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
      const at = (name: string) => gl.getUniformLocation(program, name);
      this.uniforms = {
        res: at('res'),
        ph: at('ph'),
        level: at('level'),
        energy: at('energy'),
        swirl: at('swirl'),
        light: at('light'),
        cA: at('cA'),
        cB: at('cB'),
        cField: at('cField'),
      };
      this.program = program;
      this.ctx = gl;
    } catch {
      this.releaseGl(true);
    }
  }

  private releaseGl(lose: boolean): void {
    const gl = this.ctx;
    if (gl && lose) {
      if (this.program) gl.deleteProgram(this.program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    this.ctx = null;
    this.program = null;
    this.uniforms = null;
  }

  /** Frame with the current mood only; used when nothing moves. */
  redrawStill(): void {
    if (this.disposed) return;
    if (calm()) this.settle();
    else if (!animating()) this.draw();
  }

  /** Reduced motion: advance the state to its resting values and draw one frame. */
  settle(): void {
    this.sparks = [];
    for (let i = 0; i < 60; i += 1) this.step(0.05, 0, true);
    this.draw();
  }

  step(dt: number, voice: number, still = false): void {
    const mood = MOODS[this.mood];
    const n = this.now;
    const k = 1 - Math.exp(-dt * 4.5);
    n.energy += (mood.energy - n.energy) * k;
    n.speed += (mood.speed - n.speed) * k;
    n.amp += (mood.amp - n.amp) * k;
    n.mesh += (mood.mesh - n.mesh) * k;
    n.swirl += (mood.swirl - n.swirl) * k;
    const a = tokenColour(mood.a);
    const b = tokenColour(mood.b);
    for (let i = 0; i < 3; i += 1) {
      n.a[i] = (n.a[i] ?? 0) + ((a[i] ?? 0) - (n.a[i] ?? 0)) * k;
      n.b[i] = (n.b[i] ?? 0) + ((b[i] ?? 0) - (n.b[i] ?? 0)) * k;
    }
    const target = n.amp + (mood.voice ? voice * 0.85 : 0);
    n.level += (target - n.level) * (1 - Math.exp(-dt * (target > n.level ? 16 : 7)));
    this.phase += dt * n.speed;
    if (!still && this.mood === 'thinking' && Math.random() < dt * 14) {
      this.sparks.push({ edge: Math.floor(Math.random() * meshData().edges.length), t: 0 });
    }
    this.sparks = this.sparks.filter((spark) => {
      spark.t += dt * 2.4;
      return spark.t < 1;
    });
  }

  draw(): void {
    if (this.disposed) return;
    const size = this.host.clientWidth;
    if (size === 0) return;
    const ratio = Math.min(window.devicePixelRatio || 1, this.options.maxRatio, 2);
    const px = Math.round(size * ratio);
    const n = this.now;
    const high = highContrast();
    for (const canvas of [this.gl, this.flat]) {
      if (canvas.width !== px) {
        canvas.width = px;
        canvas.height = px;
      }
    }
    const gl = this.ctx;
    const u = this.uniforms;
    if (gl && !gl.isContextLost()) {
      gl.viewport(0, 0, px, px);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!high && u) {
        gl.uniform2f(u.res, px, px);
        gl.uniform1f(u.ph, this.phase);
        gl.uniform1f(u.level, n.level);
        gl.uniform1f(u.energy, n.energy);
        gl.uniform1f(u.swirl, n.swirl);
        gl.uniform1f(u.light, document.documentElement.dataset['theme'] === 'light' ? 1 : 0);
        gl.uniform3fv(u.cA, n.a);
        gl.uniform3fv(u.cB, n.b);
        gl.uniform3fv(u.cField, tokenColour('--core-field'));
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    const c = this.flat.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, px, px);
    const sphereDrawn = gl !== null && !high;
    if (!this.options.mesh) {
      if (!sphereDrawn) {
        c.strokeStyle = getComputedStyle(this.host).color;
        c.lineWidth = 2 * ratio;
        c.beginPath();
        c.arc(px / 2, px / 2, px * 0.3, 0, Math.PI * 2);
        c.stroke();
      }
      return;
    }
    this.drawMesh(c, px, ratio, high);
  }

  private drawMesh(c: CanvasRenderingContext2D, px: number, ratio: number, high: boolean): void {
    const n = this.now;
    const { points, edges } = meshData();
    const radius = px * 0.3 * (1.13 + n.level * 0.12);
    const ry = this.phase * 0.22;
    const rx = 0.21;
    const cy = Math.cos(ry);
    const sy = Math.sin(ry);
    const cx = Math.cos(rx);
    const sx = Math.sin(rx);
    const projected = points.map(([x, y, z], i) => {
      const bump = 1 + n.level * 0.22 * Math.sin(this.phase * 2.2 + i * 1.7);
      const px1 = x * cy + z * sy;
      const z0 = -x * sy + z * cy;
      const py = y * cx - z0 * sx;
      const pz = y * sx + z0 * cx;
      return [px / 2 + px1 * radius * bump, px / 2 - py * radius * bump, pz] as const;
    });
    const ink: Rgb = high ? tokenColour('--text') : n.a;
    const dot: Rgb = high ? tokenColour('--text') : n.b;
    const strength = high ? 1 : n.mesh;
    c.lineWidth = ratio;
    for (const [ia, ib] of edges) {
      const a = projected[ia];
      const b = projected[ib];
      if (!a || !b) continue;
      const z = (a[2] + b[2]) / 2;
      c.strokeStyle = css(ink, high ? (z > 0 ? 1 : 0.25) : (0.16 + (0.5 * (z + 1)) / 2) * strength);
      c.beginPath();
      c.moveTo(a[0], a[1]);
      c.lineTo(b[0], b[1]);
      c.stroke();
    }
    for (const v of projected) {
      c.fillStyle = css(dot, (0.2 + (0.75 * (v[2] + 1)) / 2) * Math.min(1, strength + 0.2));
      c.beginPath();
      c.arc(v[0], v[1], (1 + (v[2] + 1) * 0.65) * ratio, 0, Math.PI * 2);
      c.fill();
    }
    for (const spark of this.sparks) {
      const edge = edges[spark.edge];
      const a = edge ? projected[edge[0]] : undefined;
      const b = edge ? projected[edge[1]] : undefined;
      if (!a || !b) continue;
      c.fillStyle = css(n.b, Math.sin(spark.t * Math.PI));
      c.beginPath();
      c.arc(
        a[0] + (b[0] - a[0]) * spark.t,
        a[1] + (b[1] - a[1]) * spark.t,
        2.6 * ratio,
        0,
        Math.PI * 2,
      );
      c.fill();
    }
  }

  /** Release the WebGL context and remove the canvases. Safe to call twice. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cores.delete(this);
    for (const observer of this.observers) observer.disconnect();
    this.gl.removeEventListener('webglcontextlost', this.onLost);
    this.gl.removeEventListener('webglcontextrestored', this.onRestored);
    this.releaseGl(true);
    this.gl.remove();
    this.flat.remove();
  }
}

/* ------------------------------ one clock ----------------------------- */

const cores = new Set<CoreRenderer>();
let frame = 0;
let last = 0;
let observing = false;

function animating(): boolean {
  return frame !== 0;
}

function anyToDraw(): boolean {
  if (document.hidden || calm()) return false;
  for (const core of cores) if (core.active) return true;
  return false;
}

function tick(ms: number): void {
  frame = 0;
  if (!anyToDraw()) return;
  const t = ms / 1000;
  const dt = Math.min(0.05, t - last || 0.016);
  const live = [...cores].filter((core) => core.active);
  const quiet = live.every((core) => core.quiet);
  if (!quiet || t - last > 0.031) {
    last = t;
    const voice = getVoiceLevel();
    for (const core of live) {
      core.step(dt, voice);
      core.draw();
    }
  }
  frame = requestAnimationFrame(tick);
}

function onEnvironmentChange(): void {
  invalidatePalette();
  for (const core of cores) core.restyle();
  wake();
}

/** Starts the shared frame loop when something needs drawing; it stops by itself. */
function wake(): void {
  if (!observing && typeof document !== 'undefined') {
    observing = true;
    document.addEventListener('visibilitychange', wake);
    reducedMotion?.addEventListener('change', onEnvironmentChange);
    new MutationObserver(onEnvironmentChange).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-contrast'],
    });
  }
  if (frame === 0 && anyToDraw()) {
    last = 0;
    frame = requestAnimationFrame(tick);
  }
}
