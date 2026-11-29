import {
  add,
  cross,
  dot,
  length,
  mix,
  scale,
  sub,
  unit,
  type Point3,
} from "./swingJoints";

export const up = { x: 0, y: 1, z: 0 },
  right = { x: 1, y: 0, z: 0 },
  front = { x: 0, y: 0, z: 1 };
export type Basis = { x: Point3; y: Point3; z: Point3 };
export function offset(p: Point3, axis: Point3, amount: number) {
  return add(p, scale(axis, amount));
}
export function frame(vertical: Point3, side: Point3 = right): Basis {
  const y = length(vertical) > 0.0001 ? unit(vertical) : up;
  const lateral = cross(y, side);
  const z = unit(
    length(lateral) > 0.01
      ? cross(side, y)
      : cross(Math.abs(y.x) < 0.9 ? right : front, y),
  );
  return { x: cross(y, z), y, z };
}
export function local(
  p: Point3,
  b: Basis,
  x: number,
  y: number,
  z: number,
): Point3 {
  return {
    x: p.x + b.x.x * x + b.y.x * y + b.z.x * z,
    y: p.y + b.x.y * x + b.y.y * y + b.z.y * z,
    z: p.z + b.x.z * x + b.y.z * y + b.z.z * z,
  };
}
export type Ring = [t: number, width: number, depth?: number, shift?: number];
export type Section = {
  p: Point3;
  axes: Basis;
  width: number;
  depth: number;
};
export function section(
  p: Point3,
  axes: Basis,
  width: number,
  depth = width,
): Section {
  return { p, axes, width, depth };
}
const tau = 2 * Math.PI;
const circles = new Map<number, Float32Array>();
function circle(n: number) {
  let lut = circles.get(n);
  if (!lut) {
    lut = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      lut[i * 2] = Math.cos((tau * i) / n);
      lut[i * 2 + 1] = Math.sin((tau * i) / n);
    }
    circles.set(n, lut);
  }
  return lut;
}

// One buffer per viewer, reused across frames. Positions, smooth normals and
// linear interpolation of vertex colors share the same indexed triangles.
export class FigureSurface {
  static readonly vertexBytes = 16384 * 9 * 4;
  private readonly data = new Float32Array(FigureSurface.vertexBytes / 4);
  private readonly elements = new Uint16Array(98304);
  private count = 0;
  indexCount = 0;
  get vertexCount() {
    return this.count;
  }
  reset() {
    this.count = 0;
    this.indexCount = 0;
  }
  finish() {
    if (
      this.count > this.data.length / 9 ||
      this.indexCount > this.elements.length
    )
      throw new RangeError("Figure exceeded its mesh budget");
    return {
      vertices: this.data.subarray(0, this.count * 9),
      indices: this.elements.subarray(0, this.indexCount),
    };
  }
  vertex(x: number, y: number, z: number, c: number) {
    const d = this.data,
      i = 9 * this.count++;
    d[i] = x;
    d[i + 1] = y;
    d[i + 2] = z;
    d[i + 3] = 0;
    d[i + 4] = 0;
    d[i + 5] = 0;
    d[i + 6] = (c >> 16) / 255;
    d[i + 7] = ((c >> 8) & 255) / 255;
    d[i + 8] = (c & 255) / 255;
  }
  // Garment triangles use the material slot for rest coordinates. This
  // keeps the sleeve and belt edges straight as the mesh bends and avoids
  // adding a fourth attribute or a texture to the mobile renderer.
  garmentVertex(x: number, y: number, z: number, side: number, height: number) {
    this.vertex(x, y, z, 0);
    const i = 9 * this.count - 3;
    this.data[i] = -1;
    this.data[i + 1] = side;
    this.data[i + 2] = height;
  }
  triangle(a: number, b: number, c: number) {
    const e = this.elements;
    e[this.indexCount++] = a;
    e[this.indexCount++] = b;
    e[this.indexCount++] = c;
    const d = this.data;
    a *= 9;
    b *= 9;
    c *= 9;
    const ux = d[b]! - d[a]!,
      uy = d[b + 1]! - d[a + 1]!,
      uz = d[b + 2]! - d[a + 2]!;
    const vx = d[c]! - d[a]!,
      vy = d[c + 1]! - d[a + 1]!,
      vz = d[c + 2]! - d[a + 2]!;
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx;
    for (let k = 0; k < 3; k++) {
      const i = (k === 0 ? a : k === 1 ? b : c) + 3;
      d[i] = d[i]! + x;
      d[i + 1] = d[i + 1]! + y;
      d[i + 2] = d[i + 2]! + z;
    }
  }
  quad(a: number, b: number, c: number, d: number) {
    this.triangle(a, b, c);
    this.triangle(a, c, d);
  }
  // Join successive cross sections of the head, hands and guide markers.
  loft(rows: Section[], color: number, n = 20) {
    const lut = circle(n);
    for (let j = 0; j < rows.length; j++) {
      const { p, axes, width, depth } = rows[j]!;
      const base = this.count;
      for (let i = 0; i < n; i++) {
        const a = lut[i * 2]!,
          b = lut[i * 2 + 1]!;
        const x = a * width,
          z = b * depth;
        this.vertex(
          p.x + x * axes.x.x + z * axes.z.x,
          p.y + x * axes.x.y + z * axes.z.y,
          p.z + x * axes.x.z + z * axes.z.z,
          color,
        );
      }
      if (!j) continue;
      for (let i = 0; i < n; i++) {
        const a = base + i,
          b = base + ((i + 1) % n);
        this.quad(a - n, a, b, b - n);
      }
    }
  }
  along(
    a: Point3,
    b: Point3,
    profile: Ring[],
    c: number,
    side = right,
    n = 20,
  ) {
    const basis = frame(sub(b, a), side);
    this.loft(
      profile.map(([t, w, d = w, h = 0]) =>
        section(offset(mix(a, b, t), basis.z, h), basis, w, d),
      ),
      c,
      n,
    );
  }
  oval(
    center: Point3,
    f: Basis,
    w: number,
    h: number,
    d: number,
    c: number,
    n = 12,
  ) {
    const rows: Section[] = [];
    const steps = Math.max(5, Math.floor(n / 2));
    for (let i = 0; i <= steps; i++) {
      const theta = (Math.PI * i) / steps,
        r = Math.sin(theta);
      rows.push(
        section(offset(center, f.y, -Math.cos(theta) * h), f, w * r, d * r),
      );
    }
    this.loft(rows, c, n);
  }
  cord(a: Point3, b: Point3, r: number, c: number, n = 8) {
    const delta = sub(a, b);
    if (dot(delta, delta) < 1e-10) return;
    this.along(
      a,
      b,
      [
        [0, r],
        [1, r],
      ],
      c,
      right,
      n,
    );
  }
}
