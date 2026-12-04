import suitSource from "../../assets/swing/suit.obj?raw";
import { FigureSurface } from "../../domain/golf/figureSurface";
import { golferMesh, readSuit } from "../../domain/golf/golferMesh";
import { mix, type Pose } from "../../domain/golf/swingJoints";
import type { ClubDrawing } from "../../domain/golf/swingTrace";

let shape: ReturnType<typeof readSuit> | undefined;

const vertex = `#version 300 es
in vec3 position;
in vec3 normal;
in vec3 color;
uniform vec3 center;
uniform vec2 fit;
uniform vec2 turn;
uniform vec2 tilt;
uniform int pass;
uniform float floorY;
uniform vec4 blockers[8];
out vec3 tone;
out vec3 facing;
out vec3 at;
out float occlusion;
vec3 camera(vec3 p){
 float x=p.x*turn.x-p.z*turn.y;
 float z=p.z*turn.x+p.x*turn.y;
 return vec3(x,p.y*tilt.x-z*tilt.y, p.y*tilt.y+z*tilt.x);
}
void main(){
 at=position;
 if(pass==0){
  vec2 corner=vec2(gl_VertexID & 1,gl_VertexID >> 1)*2.-1.;
  at=vec3(center.x+corner.x,floorY,center.z+corner.y);
 }
 vec3 p=camera(at-center);
 gl_Position=vec4(p.xy*fit,-p.z*.29,1.);
 vec3 n=normal*inversesqrt(max(dot(normal,normal),1e-22));
 facing=camera(n);
 tone=color;
 occlusion=0.;
 // Soft contact shading where the head, arms and torso pass each other.
 if(pass==1){
  for(int i=0;i<8;i++){
   vec3 v=blockers[i].xyz-at;
   float k=inversesqrt(max(dot(v,v),.0001));
   float r=min(1.,blockers[i].w*k);
   occlusion+=max(0.,dot(n,v)*k+.16)*r*r;
  }
 }
}`;
const fragment = `#version 300 es
precision highp float;
precision highp int;
in vec3 tone;
in vec3 facing;
in vec3 at;
in float occlusion;
uniform vec3 center;
uniform vec4 feet[2];
uniform int pass;
out vec4 pixel;

// Fabric boundaries in the unposed mesh, softened by one screen pixel.
float seam(float d){
 float edge=max(fwidth(d)*.55,.0001);
 return smoothstep(-edge,edge,d);
}
vec3 uniformColor(vec2 rest){
 float y=rest.y;
 float sleeve=min(rest.x-.195,(rest.x-.167)*.64+(.476-y)*.77-.139);
 vec3 red=vec3(.90,.205,.245);
 vec3 cuff=mix(red,vec3(.63,.095,.14),seam(sleeve+.013));
 vec3 shirt=mix(cuff,vec3(.824,.718,.62),seam(sleeve));
 vec3 shoe=mix(vec3(.53,.59,.66),vec3(.95,.96,.94),seam(y+.855));
 vec3 trousers=mix(shoe,vec3(.325,.38,.465),seam(y+.76));
 vec3 belt=mix(trousers,vec3(.13,.156,.22),seam(y-.028));
 return mix(belt,shirt,seam(y-.062));
}
float contact(vec4 foot){
 vec2 d=at.xz-foot.xy;
 float along=dot(d,foot.zw);
 float across=dot(d,vec2(-foot.w,foot.z));
 return exp(-across*across*156.-along*along*36.);
}
vec4 ground(){
 vec2 p=at.xz-center.xz;
 float r=length(p);
 float shadow=min(1.,contact(feet[0])+contact(feet[1]));
 float aa=max(.0001, fwidth(r));
 float trace=1.-smoothstep(0.,aa*1.35,abs(r-.55));
 float disc=1.-smoothstep(.25,.72,r);
 vec3 mat=mix(vec3(.29,.42,.55),vec3(.025,.036,.07),smoothstep(.0,.76,shadow));
 return vec4(mat,.32*disc+.27*trace+.6*shadow);
}
void main(){
 if(pass==0){pixel=ground();return;}
 if(pass==2){pixel=vec4(tone,1.);return;}
 vec3 n=facing*inversesqrt(max(dot(facing,facing),.00001));
 vec3 light=normalize(vec3(-.53,.79,.61));
 float key=max(0.,dot(n,light));
 float edge=pow(1.-clamp(abs(n.z),0.,1.),3.);
 float rim=max(0.,dot(n,normalize(vec3(.65,.38,-.59))));
 float shine=pow(max(0.,dot(n,normalize(light+vec3(0.,0.,1.)))),22.);
 vec3 diffuse=vec3(.57,.58,.63)+.072*n.y+key*vec3(.46,.45,.42);
 vec3 material=tone.r<0.?uniformColor(tone.gb):tone;
 vec3 lit=material*diffuse+vec3(.7,.84,1.)*(rim*.25+edge*.11)+shine*.032;
 pixel=vec4(lit*(1.-.46*min(1.,occlusion)),1.);
}`;
export function createFigure(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    premultipliedAlpha: false,
  });
  const program = gl?.createProgram(),
    buffer = gl?.createBuffer();
  const indexBuffer = gl?.createBuffer();
  if (!gl || !program || !buffer || !indexBuffer) return null;
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  ["position", "normal", "color"].forEach((name, i) => {
    const index = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, 3, gl.FLOAT, false, 36, 12 * i);
  });
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const fit = uniform("fit"),
    center = uniform("center"),
    turn = uniform("turn"),
    tilt = uniform("tilt"),
    pass = uniform("pass"),
    floorY = uniform("floorY"),
    feet = uniform("feet[0]"),
    blockers = uniform("blockers[0]");
  const mesh = new FigureSurface();
  const suit = (shape ??= readSuit(suitSource));
  let lastDrawing: ClubDrawing | null | undefined;
  let last: Pose | null = null,
    clubStart = 0,
    total = 0,
    body = 0;
  return {
    draw(
      pose: Pose,
      azimuth: number,
      overhead: boolean,
      showLines = true,
      trail = false,
      drawing?: ClubDrawing | null,
      paired = false,
    ) {
      if (last !== pose || drawing !== lastDrawing) {
        const {
          origin,
          bodyCount,
          clubStart: start,
          vertices,
          indices,
          floor,
          left,
          right,
          head,
          chest,
          hips,
        } = golferMesh(pose, mesh, suit, drawing);
        last = pose;
        lastDrawing = drawing;
        if (total !== indices.length) {
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.DYNAMIC_DRAW);
          total = indices.length;
        }
        if (!body)
          gl.bufferData(
            gl.ARRAY_BUFFER,
            FigureSurface.vertexBytes,
            gl.DYNAMIC_DRAW,
          );
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices);
        body = bodyCount;
        clubStart = start;
        gl.uniform3f(center, origin.x, origin.y, origin.z);
        gl.uniform1f(floorY, floor);
        gl.uniform4fv(
          feet,
          [left, right].flatMap(({ pad, direction }) => [
            pad.x,
            pad.z,
            direction.x,
            direction.z,
          ]),
        );
        const shades = [
          [head, 0.106],
          [chest, 0.124],
          [mix(hips, chest), 0.123],
          [hips, 0.13],
          [mix(pose.leftShoulder, pose.leftElbow), 0.066],
          [mix(pose.rightShoulder, pose.rightElbow), 0.066],
          [mix(pose.leftElbow, pose.leftWrist), 0.049],
          [mix(pose.rightElbow, pose.rightWrist), 0.049],
        ] as const;
        gl.uniform4fv(
          blockers,
          shades.flatMap(([p, r]) => [p.x, p.y, p.z, r]),
        );
      }
      const density = Math.min(window.devicePixelRatio, 2);
      const width = Math.round(canvas.clientWidth * density),
        height = Math.round(canvas.clientHeight * density);
      if (!width || !height) return;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      }
      const wide =
        trail && !overhead ? Math.max(0, 1 - Math.abs(azimuth) / 45) : 0;
      const scale =
        Math.min(
          width /
            (overhead ? 1.94 : paired ? 1.61 + 0.2 * wide : 1.76 + 0.9 * wide),
          height / (overhead ? 1.85 : 2.05 + 0.36 * wide),
        ) * 2;
      const yaw = (azimuth * Math.PI) / 180,
        pitch = overhead ? Math.PI / 2 : 0.055;
      gl.uniform2f(fit, scale / width, scale / height);
      gl.uniform2f(turn, Math.cos(yaw), Math.sin(yaw));
      gl.uniform2f(tilt, Math.cos(pitch), Math.sin(pitch));
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.uniform1i(pass, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.enable(gl.DEPTH_TEST);
      gl.uniform1i(pass, 1);
      gl.drawElements(gl.TRIANGLES, body, gl.UNSIGNED_SHORT, 0);
      gl.disable(gl.DEPTH_TEST);
      gl.uniform1i(pass, 2);
      if (showLines) {
        gl.drawElements(
          gl.TRIANGLES,
          clubStart - body,
          gl.UNSIGNED_SHORT,
          body * 2,
        );
      }
      if (trail && !overhead && azimuth === 0 && total > clubStart)
        gl.drawElements(
          gl.TRIANGLES,
          total - clubStart,
          gl.UNSIGNED_SHORT,
          clubStart * 2,
        );
    },
    dispose() {
      last = null;
      lastDrawing = null;
      gl.deleteBuffer(buffer);
      gl.deleteBuffer(indexBuffer);
      gl.deleteProgram(program);
    },
  };
}
