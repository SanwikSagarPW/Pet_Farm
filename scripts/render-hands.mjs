/**
 * Renders the 3D hands and the child of the tutorial (src/components/TutorialHands.tsx) to public/assets/hands.
 * A hand is a skeleton with soft skin around it, so a new pose is only a few joint angles.
 *
 *   npm run hands              (needs Edge or Chrome; add `-- <folder>` for PNG previews there)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const FRAMES = 10;
const RAD = Math.PI / 180;
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const sub = (a, b) => add(a, b, -1);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const unit = (a) => a.map((v) => v / Math.hypot(...a));
const mix = (a, b, t) => (Array.isArray(a) ? a.map((v, i) => mix(v, b[i], t)) : a + (b - a) * t);

/** The right hand seen from its back: thumb at -x, fingers along +y, back of the hand towards +z. */
const FINGERS = [
  { base: [-0.34, 0.92, 0], bones: [0.38, 0.25, 0.17], r: [0.15, 0.142, 0.132, 0.115], splay: -5 },
  { base: [-0.1, 0.98, 0.03], bones: [0.42, 0.28, 0.18], r: [0.152, 0.144, 0.134, 0.117], splay: -1 },
  { base: [0.15, 0.94, 0.02], bones: [0.39, 0.26, 0.17], r: [0.146, 0.138, 0.128, 0.112], splay: 4 },
  { base: [0.38, 0.83, -0.02], bones: [0.3, 0.19, 0.15], r: [0.132, 0.124, 0.115, 0.1], splay: 10 },
];
const THUMB = { base: [-0.24, 0.24, -0.06], bones: [0.42, 0.33, 0.22], r: [0.2, 0.168, 0.155, 0.132] };

/** Joint positions from the bend of each joint (degrees), and a thumb that reaches for a point. */
function skeleton({ bends, spread = 1, thumb, via, nail }) {
  const joints = [], nails = [];
  FINGERS.forEach((f, i) => {
    let p = f.base, angle = 0, dir;
    const side = f.splay * spread * RAD;
    joints.push([...p, f.r[0]]);
    f.bones.forEach((length, k) => {
      angle += bends[i][k] * RAD;
      dir = [Math.sin(side) * Math.cos(angle), Math.cos(side) * Math.cos(angle), -Math.sin(angle)];
      p = add(p, dir, length);
      joints.push([...p, f.r[k + 1]]);
    });
    nails.push(unit([Math.sin(side) * Math.sin(angle), Math.sin(angle), Math.cos(angle)]));
  });
  // The thumb: pull the chain to its goal and back to its root until it fits.
  let chain = [THUMB.base, via[0], via[1], thumb];
  for (let n = 0; n < 40; n++) {
    chain[3] = thumb;
    for (let k = 2; k >= 0; k--) chain[k] = add(chain[k + 1], unit(sub(chain[k], chain[k + 1])), THUMB.bones[k]);
    chain[0] = THUMB.base;
    for (let k = 0; k < 3; k++) chain[k + 1] = add(chain[k], unit(sub(chain[k + 1], chain[k])), THUMB.bones[k]);
  }
  chain.forEach((p, k) => joints.push([...p, THUMB.r[k]]));
  const along = unit(sub(chain[3], chain[2]));
  nails.push(unit(add(nail, along, -dot(nail, along))));
  return { joints, nails };
}

const PINCH_OPEN = { bends: [[20, 24, 12], [22, 30, 14], [16, 26, 12], [10, 22, 12]], thumb: [-0.5, 0.5, -0.88], via: [[-0.4, 0.3, -0.42], [-0.47, 0.37, -0.7]], nail: [-0.8, -0.45, -0.2] };
const PINCH_SHUT = { bends: [[52, 58, 24], [30, 38, 18], [22, 32, 16], [14, 26, 14]], thumb: [-0.38, 0.75, -0.66], via: [[-0.48, 0.3, -0.42], [-0.5, 0.48, -0.66]], nail: [-0.8, -0.45, -0.2] };
const blend = (t) => Object.fromEntries(Object.keys(PINCH_OPEN).map((k) => [k, mix(PINCH_OPEN[k], PINCH_SHUT[k], t)]));

/** The child looks along +x and holds the phone in the right hand (+z, near us). The left hand goes behind the phone. */
const KID = { hand: 0.4, phone: [0.98, 1.36, 0.08] };
const GRIP = { bends: [[62, 48, 20], [64, 48, 20], [66, 48, 20], [68, 48, 20]], spread: 0.6, thumb: [-0.42, 0.72, -0.62], via: [[-0.5, 0.45, -0.25], [-0.52, 0.6, -0.45]], nail: [-0.9, 0.2, 0.2] };
const turned = (angle) => [Math.cos(angle * RAD), Math.sin(angle * RAD), 0];

/** Where the elbow is when an arm of two equal parts reaches from the shoulder to the wrist: below the line between them. */
function elbow(from, to, part) {
  const line = sub(to, from), d = Math.min(Math.hypot(...line), part * 1.98);
  const along = unit(line), down = unit(add([0.05, -1, 0], along, -dot([0.05, -1, 0], along)));
  return add(add(from, along, d / 2), down, Math.sqrt(part * part - (d * d) / 4));
}

/** `lift`: the arm goes from hanging down (0) to behind the phone (1). `pinch`: 0 open, 1 closed. */
function child({ lift, pinch }) {
  const right = skeleton(GRIP), left = skeleton(blend(pinch));
  const flip = (p) => [-p[0], ...p.slice(1)]; // a left hand
  const shoulders = [[0, 0.68, 0.3], [0.02, 0.68, -0.3]];
  const reach = turned(mix(-82, 13, lift)), point = turned(mix(-70, 52, lift));
  const wrists = [[0.87, 0.93, 0.31], add([shoulders[1][0], shoulders[1][1], -0.24], reach, mix(1.05, 1.36, lift))];
  const frame = (y, z) => [[y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]], y, z];
  // Fingers along y, back of the hand along z.
  const turns = [frame(unit([0.42, 0.9, -0.05]), [0, 0.055, 0.998]), frame(point, [-point[1], point[0], 0])];
  const arms = wrists.flatMap((w, i) => {
    const end = add(w, turns[i][1], -0.17);
    return [[...shoulders[i], 0.175], [...elbow(shoulders[i], end, 0.66), 0.145], [...end, 0.125]];
  });
  return { joints: [...right.joints, ...left.joints.map(flip)], nails: [...right.nails, ...left.nails.map(flip)], body: { arms, wrists, turns } };
}

const SHOTS = {
  child: { size: [600, 412], frames: 20, arm: 0, child: (i) => child({ lift: Math.sin(Math.min(1, i / 15) * 90 * RAD), pinch: 0.45 + (0.55 * Math.max(0, i - 15)) / 4 }), yaw: 24, pitch: 7, roll: 0, center: [0.72, 1.06], zoom: 1.1 },
  pinch: { size: [900, 520], frames: FRAMES, arm: 9, pose: (t) => blend(0.45 + 0.55 * t), yaw: -62, pitch: 12, roll: 62, center: [1.46, -0.46], zoom: 1.56 },
  point: { size: [300, 440], frames: 1, arm: 0.95, pose: () => ({ bends: [[4, 6, 4], [78, 92, 50], [80, 94, 50], [80, 92, 50]], spread: 0.4, thumb: [-0.22, 0.72, -0.42], via: [[-0.52, 0.45, -0.1], [-0.45, 0.65, -0.35]], nail: [-0.5, 0.1, 0.9] }), yaw: -14, pitch: 24, roll: 8, center: [0.02, 0.2], zoom: 1.64 },
};

/** Runs in the page: draws one picture by walking along each ray until it meets the skin. */
function draw({ joints, nails, size, yaw, pitch, roll, center, zoom, arm, body }) {
  const SS = 3, [W, H] = size;
  const canvas = (window.big ??= document.createElement('canvas'));
  canvas.width = W * SS; canvas.height = H * SS;
  const gl = (window.gl ??= canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true }));
  if (!window.program) {
    const make = (type, code) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, code); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = (window.program = gl.createProgram());
    gl.attachShader(p, make(gl.VERTEX_SHADER, `#version 300 es
      void main(){ vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1.; gl_Position = vec4(p, 0, 1); }`));
    gl.attachShader(p, make(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float;
      uniform vec4 J[40]; uniform vec3 N[10]; uniform vec4 arms[6]; uniform mat3 turn[2]; uniform vec3 wrist[2]; uniform bool kid; uniform vec2 size, center; uniform float zoom, arm; uniform mat3 view;
      out vec4 color;
      float smax(float a, float b, float k){ float h = max(k - abs(a - b), 0.) / k; return max(a, b) + h*h*h*k/6.; }
      float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h*h*h*k/6.; }
      float bone(vec3 p, vec4 a, vec4 b){
        vec3 ba = b.xyz - a.xyz, pa = p - a.xyz; float t = clamp(dot(pa, ba) / dot(ba, ba), 0., 1.);
        return length(pa - ba*t) - mix(a.w, b.w, t);
      }
      float finger(vec3 p, int f, int o){
        int i = f*4 + o*20;
        float d = smin(bone(p, J[i], J[i+1]), bone(p, J[i+1], J[i+2]), .05);
        d = smin(d, bone(p, J[i+2], J[i+3]), .04);
        return smin(d, length(p - J[i+1].xyz) - J[i+1].w*1.0, .06); // knuckle
      }
      float skin(vec3 p, int o){
        float palm = bone(p, vec4(-.17,.12,-.03,.19), vec4(-.29,.84,-.02,.15));
        palm = smin(palm, bone(p, vec4(-.05,.1,-.02,.2), vec4(-.09,.9,.0,.155)), .16);
        palm = smin(palm, bone(p, vec4(.08,.1,-.02,.19), vec4(.12,.86,-.01,.15)), .16);
        palm = smin(palm, bone(p, vec4(.16,.14,-.04,.18), vec4(.31,.76,-.04,.14)), .16);
        palm = smin(palm, bone(p, vec4(0,.1,-.02,.23), vec4(0, kid ? -.35 : -1.,-.02,.25)), .2);
        palm = smin(palm, bone(p, vec4(-.2,.25,-.1,.17), J[17 + o*20]), .2); // ball of the thumb
        float f = 1e3;
        for (int i = 0; i < 4; i++) f = smin(f, finger(p, i, o), .025);
        float d = smin(palm, f, .1);
        return smin(d, finger(p, 4, o), .06);
      }
      float cuff(vec3 p){
        float a = length(p.xz) - .33 - .02*cos((p.y + .34)*9.);
        vec2 q = vec2(a, abs(p.y + .34) - .1); return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .05;
      }
      float sleeve(vec3 p){
        float fold = .005*sin(p.y*13. + sin(atan(p.z, p.x)*2.)*1.6);
        float a = length(p.xz) - .35 - fold - .03*smoothstep(-.5, -2., p.y); return max(max(a, p.y + .4), -p.y - arm)*.8;
      }
      // ---- The child: looks along +x. Hands are ${KID.hand} of the size above.
      const float S = ${KID.hand};
      vec3 local(vec3 p, int o){ return transpose(turn[o]) * (p - wrist[o]) / S; }
      const vec3 HEAD = vec3(.06, 1.52, 0);
      float ball(vec3 p, vec3 c, vec3 r){ vec3 q = (p - c)/r; float k = length(q); return k*(k - 1.)/length(q/r); }
      float face(vec3 p){
        float d = smin(ball(p, HEAD, vec3(.45,.46,.43)), ball(p, HEAD + vec3(.12,-.2,0), vec3(.3,.24,.32)), .12);
        d = smin(d, length(p - HEAD - vec3(.46,-.06,0)) - .045, .06);
        vec3 e = vec3(p.xy, abs(p.z)) - HEAD - vec3(-.04,-.05,.43);
        d = smin(d, max(length(e) - .115, -(length(e - vec3(.03,0,.09)) - .07)), .03);
        return smin(d, bone(p, vec4(0,.9,0,.15), vec4(.03,1.2,0,.15)), .05);
      }
      float hair(vec3 p){
        vec3 q = p - HEAD;
        float strand = .012*sin(atan(q.z, q.y + .1)*26. + q.x*9.) + .006*sin(atan(q.z, q.y)*57.);
        float d = ball(p, HEAD + vec3(-.045,.05,0), vec3(.52,.51,.49)) + strand;
        float line = dot(q - vec3(.2,.2,0), normalize(vec3(.75,-.66,0))) + .035*sin(q.z*17. + 1.); // the edge around the face
        d = smax(d, line, .05);
        d = smax(d, -(length(vec3(q.xy, abs(q.z)) - vec3(.02,-.08,.5)) - .15), .04);
        return smin(d, bone(p, vec4(HEAD + vec3(-.05,.5,0), .06), vec4(HEAD + vec3(.1,.6,.05), .012)), .06);
      }
      float shirt(vec3 p){
        float d = bone(p*vec3(1,1,.86), vec4(-.02,-.5,0,.4), vec4(0,.62,0,.31));
        for (int o = 0; o < 2; o++){
          float a = smin(bone(p, arms[o*3], arms[o*3+1]), bone(p, arms[o*3+1], arms[o*3+2]), .06);
          d = smin(d, a + .004*sin(p.x*40. + p.y*34.), o == 0 ? .1 : .1);
        }
        return d;
      }
      float collar(vec3 p){ vec3 q = p - vec3(.01,.93,0); return length(vec2(length(q.xz) - .19, q.y)) - .05; }
      float box(vec3 p, vec3 b, float r){ vec3 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - r; }
      const vec3 PHONE = vec3(${KID.phone});
      float phone(vec3 p){ return box(p - PHONE, vec3(.04,.4,.215), .035); }
      float lens(vec3 p){ vec3 q = p - PHONE - vec3(.045,.27,.08); return max(length(q.yz) - .075, abs(q.x) - .03) - .01; }
      float cuffs(vec3 p){ return min(cuff(local(p, 0)), cuff(local(p, 1)))*S; }
      float hands(vec3 p){
        float d = 1e3;
        for (int o = 0; o < 2; o++){ vec3 q = local(p, o); float far = length(q - vec3(0,.7,-.2)) - 1.5; d = min(d, far > .3 ? far : skin(q, o)); }
        return d*S;
      }
      float map(vec3 p){
        if (kid) return .8*min(min(min(face(p), hair(p)), min(shirt(p), collar(p))), min(min(phone(p), lens(p)), min(hands(p), cuffs(p))));
        return min(skin(p, 0), min(cuff(p), sleeve(p)));
      }
      float mark(float d){ return smoothstep(.006, -.006, d); }
      vec3 paintFace(vec3 p, vec3 base, inout float gloss){
        vec3 q = p - HEAD; float z = abs(q.z);
        if (q.x < .1) return base;
        base = mix(base, vec3(1.,.5,.42), .5*smoothstep(.13, .03, length(vec2(z - .27, q.y + .13))));
        vec2 e = vec2(z - .165, q.y - .04)/vec2(.05,.075);
        float eye = q.z < 0. ? 0. : smoothstep(1.06, .94, length(e)); // the far eye would only be a sliver
        base = mix(base, vec3(.16,.09,.07), eye);
        base = mix(base, vec3(1.), eye*smoothstep(1.1, .9, length((vec2(q.z*sign(q.z) - .15, q.y - .068))/vec2(.017,.021))));
        gloss = mix(gloss, .5, eye);
        base = mix(base, vec3(.36,.2,.12), step(0., q.z)*mark(length(vec2(max(abs(z - .17) - .05, 0.), q.y - .165 + 3.*(z - .17)*(z - .17))) - .013));
        float smile = abs(length(vec2(q.z, q.y + .1)) - .115) - .012;
        base = mix(base, vec3(.62,.2,.16), mark(smile)*smoothstep(-.15, -.165, q.y));
        return base;
      }
      vec3 normal(vec3 p){ vec2 e = vec2(.0015, 0); return normalize(vec3(map(p+e.xyy)-map(p-e.xyy), map(p+e.yxy)-map(p-e.yxy), map(p+e.yyx)-map(p-e.yyx))); }
      void main(){
        vec2 uv = (gl_FragCoord.xy - .5*size) / size.y * 2. * zoom;
        vec3 ro = view * vec3(uv + center, 5.) + (kid ? vec3(0) : vec3(0,.55,-.15)), rd = view * vec3(0,0,-1);
        float t = 0., d = 0.; bool hit = false;
        for (int i = 0; i < 160; i++){ d = map(ro + rd*t); if (d < .0008){ hit = true; break; } t += d*.85; if (t > 10.) break; }
        if (!hit){ color = vec4(0); return; }
        vec3 p = ro + rd*t, n = normal(p), v = -rd;
        vec3 L = normalize(view * vec3(-.45, .75, .65)), F = normalize(view * vec3(.8, .1, .5));
        int o = 0; vec3 pw = p, nw = n; float s, c, sl, other = 1e3;
        if (kid){
          o = skin(local(p, 0), 0) < skin(local(p, 1), 1) ? 0 : 1;
          s = hands(p); c = min(cuffs(p), collar(p)); sl = shirt(p); other = min(min(face(p), hair(p)), min(phone(p), lens(p)));
        } else { s = skin(p, 0); c = cuff(p); sl = sleeve(p); }
        float ao = 0.; for (int i = 1; i <= 5; i++){ float h = (kid ? .03 : .05)*float(i); ao += (h - map(p + n*h)) / float(i); } ao = clamp(1. - 1.9*ao, 0., 1.);
        float sh = 1., q = .03; for (int i = 0; i < 40; i++){ float h = map(p + L*q); sh = min(sh, 9.*h/q); q += clamp(h, .02, .1); if (h < .001 || q > 2.) break; } sh = clamp(sh, 0., 1.);
        float dif = dot(n, L), rim = pow(1. - max(dot(n, v), 0.), 3.);
        vec3 base, lit; float gloss = .12, power = 18.;
        if (kid && other < min(s, min(c, sl))){
          float fa = face(p), ha = hair(p), ph = phone(p);
          vec3 cold = mix(vec3(.5,.46,.6), vec3(1.1), clamp((dif + .3)/1.3, 0., 1.)*mix(.6, 1., sh));
          if (ph <= other){ base = vec3(.13,.12,.24); lit = cold; gloss = .35; power = 40.; if (n.x < -.8 && abs(p.y - PHONE.y) < .35 && abs(p.z - PHONE.z) < .175){ base = vec3(.62,.86,1.); lit = vec3(1.); } }
          else if (lens(p) <= other){ base = n.x > .6 && length((p - PHONE - vec3(.045,.27,.08)).yz) < .055 ? vec3(.35,.75,1.) : vec3(.8,.8,.92); lit = cold*1.1; gloss = .6; power = 40.; }
          else if (ha <= other){ base = vec3(.42,.24,.14)*(1. + .1*sin(atan(p.z, p.y - HEAD.y + .1)*52. + p.x*18.)); lit = mix(vec3(.55,.42,.42), vec3(1.25,1.15,1.05), clamp((dif + .4)/1.4, 0., 1.)*mix(.6, 1., sh)); gloss = .1; power = 10.; }
          else { base = paintFace(p, vec3(1.,.77,.6), gloss); lit = mix(vec3(.74,.45,.38), vec3(1.1,1.05,1.), clamp((dif + .5)/1.5, 0., 1.)*mix(.6, 1., sh)); }
        } else if (s <= min(c, sl)){
          if (kid){ p = local(p, o); n = transpose(turn[o])*n; }
          base = vec3(1., .77, .6);
          float tipsRed = 0.;
          for (int f = 0; f < 5; f++){
            int i = f*4 + o*20; vec3 a = J[i+2].xyz, b = J[i+3].xyz, ax = normalize(b - a); float r = J[i+3].w, len = length(b - a);
            vec3 nd = N[f + o*5], w = cross(ax, nd), l = p - b;
            tipsRed = max(tipsRed, smoothstep(r*2.4, r*.6, length(l)));
            // Knuckle wrinkles on the back of each middle joint
            vec3 k = p - J[i+2].xyz; float along = dot(k, ax);
            base *= 1. - .1*smoothstep(.02, .0, abs(abs(along) - .022))*smoothstep(.3, .9, dot(n, nd))*step(length(k), J[i+2].w*1.5);
            vec2 e = vec2(dot(l, w)/(r*.68), (dot(l, ax) + r*.02)/(r*.86)); float o = pow(abs(e.x), 2.5) + pow(abs(e.y), 2.5);
            if (length(l) < r*1.5 && dot(l, nd) > r*.25 && o < 1.25){
              float in_ = smoothstep(1.02, .9, o);
              base = mix(base*mix(1., .8, smoothstep(1.25, 1.02, o)), vec3(1., .82, .74), in_);
              base = mix(base, vec3(1., .95, .9), in_*smoothstep(.55, .75, e.y)); gloss = mix(gloss, .5, in_); power = mix(power, 50., in_);
            }
          }
          base = mix(base, vec3(1., .56, .42), tipsRed*.3);
          // Light shines a little through skin: shadows turn warm, not grey.
          float wrap = clamp((dif + .45)/1.45, 0., 1.)*mix(.55, 1., sh);
          lit = mix(vec3(.74, .45, .38), vec3(1.1, 1.05, 1.), wrap);
          p = pw; n = nw;
        } else {
          base = c < sl ? vec3(.97, .97, 1.) : vec3(.2, .5, .93);
          if (c < sl && !kid) base *= .94 + .06*cos(atan(p.z, p.x)*46.);
          lit = mix(vec3(.4, .42, .62), vec3(1.1), clamp((dif + .3)/1.3, 0., 1.)*mix(.6, 1., sh)); gloss = .03;
        }
        vec3 col = base*lit*mix(.6, 1., ao);
        col += base*max(dot(n, F), 0.)*.12 + gloss*pow(max(dot(reflect(-L, n), v), 0.), power)*sh;
        col = mix(col, base*vec3(.5, .25, .22), rim*.55); // a soft dark edge, readable on any background
        color = vec4(pow(clamp(col, 0., 1.), vec3(.94)), 1.);
      }`));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);
  }
  const u = (n) => gl.getUniformLocation(window.program, n);
  gl.viewport(0, 0, W * SS, H * SS);
  gl.uniform1i(u('kid'), body ? 1 : 0);
  if (body) {
    gl.uniform4fv(u('arms'), body.arms.flat()); gl.uniform3fv(u('wrist'), body.wrists.flat()); gl.uniformMatrix3fv(u('turn'), false, body.turns.flat(2));
  }
  gl.uniform4fv(u('J'), joints.flat()); gl.uniform3fv(u('N'), nails.flat());
  gl.uniform2f(u('size'), W * SS, H * SS); gl.uniform2f(u('center'), ...center); gl.uniform1f(u('zoom'), zoom); gl.uniform1f(u('arm'), arm);
  gl.uniformMatrix3fv(u('view'), false, view({ yaw, pitch, roll }).flat());
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const small = document.createElement('canvas');
  small.width = W; small.height = H;
  const g = small.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, W, H);
  return small;
}

/** The camera's right, up and back directions (columns). */
function view({ yaw, pitch, roll }) {
  const R = Math.PI / 180, [a, b, c] = [yaw * R, pitch * R, -roll * R];
  const back = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
  const right = [Math.cos(a), 0, -Math.sin(a)];
  const up = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];
  const turn = (k, l) => right.map((v, i) => v * k + up[i] * l);
  return [turn(Math.cos(c), Math.sin(c)), turn(-Math.sin(c), Math.cos(c)), back];
}

const preview = process.argv[2];
const out = preview ?? 'public/assets/hands';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', headless: true, args: ['--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
await page.addScriptTag({ content: `const KID = ${JSON.stringify({ hand: KID.hand.toFixed(2), phone: KID.phone.map((v) => v.toFixed(3)).join() })};\n${view}\n${draw}` });
for (const [name, shot] of Object.entries(SHOTS)) {
  const { pose, frames, child: kid, ...camera } = shot;
  const list = Array.from({ length: frames }, (_, i) => ({ ...(kid ? kid(i) : skeleton(pose(frames > 1 ? i / (frames - 1) : 0))), ...camera }));
  const data = await page.evaluate(({ list, type }) => {
    const [w, h] = list[0].size, sheet = document.createElement('canvas');
    sheet.width = w; sheet.height = h * list.length;
    list.forEach((f, i) => sheet.getContext('2d').drawImage(draw(f), 0, i * h));
    return sheet.toDataURL(type, 0.86);
  }, { list, type: preview ? 'image/png' : 'image/webp' });
  const bytes = Buffer.from(data.split(',')[1], 'base64');
  writeFileSync(`${out}/${name}.${preview ? 'png' : 'webp'}`, bytes);
  // Where the fingertips are in the picture (0..1), for TutorialHands.tsx.
  const m = view(camera), [w, h] = camera.size;
  const spot = (p) => {
    const q = sub(p.slice(0, 3), kid ? [0, 0, 0] : [0, 0.55, -0.15]);
    return [0.5 + ((dot(q, m[0]) - camera.center[0]) / camera.zoom / 2) * (h / w), 0.5 - (dot(q, m[1]) - camera.center[1]) / camera.zoom / 2].map((v) => +v.toFixed(3));
  };
  if (kid) console.log(name, `${(bytes.length / 1024).toFixed(0)} kB`, 'lens', spot(add(KID.phone, [0.07, 0.27, 0.08])));
  else for (const f of [list[0], list.at(-1)]) console.log(name, `${(bytes.length / 1024).toFixed(0)} kB`, 'index', spot(f.joints[3]), 'thumb', spot(f.joints[19]));
}
await browser.close();