// The desk pet uses the 192 × 208 coordinate system of assets/pet/doraemon/sprite.webp.
// A shared sphere becomes a rounded solid at each joint. +Y is up, +Z faces the reader.
// Inverted hull: https://threejs.org/docs/pages/OutlineEffect.html
// Light/shade ramp: https://github.com/vrm-c/vrm-specification/tree/master/specification/VRMC_materials_mtoon-1.0
const vertex = `
  attribute vec3 point;
  uniform vec3 center, radius;
  uniform mat3 rotation, view;
  uniform float power, bend, outline;
  varying vec3 local, normal;
  void main() {
    local = sign(point) * pow(abs(point), vec3(power));
    normal = view * rotation * (sign(point) * pow(abs(point), vec3(2. - power)) / radius);
    vec3 shape = local * radius;
    shape.y += bend * local.x * local.x;
    vec3 world = view * (center + rotation * shape);
    world += normalize(normal) * outline;
    gl_Position = vec4(world / vec3(96., 116., -160.), 1.);
  }`;

const fragment = `
  #ifdef GL_OES_standard_derivatives
    #extension GL_OES_standard_derivatives : enable
  #endif
  precision mediump float;
  varying vec3 local, normal;
  uniform sampler2D paint;
  uniform vec3 color;
  uniform bool painted, isFace;

  // One continuous color boundary on the skull, independent of the facial
  // decal's UV projection. Widen the white area under the chin to the collar.
  vec3 faceColor(vec3 p) {
    float y = p.y;
    float curve = y > 0. ? 1.32 : .36 + .19 * y;
    float edge = p.z - (.618 + y * (.72 + y * curve));
    vec3 fill = edge > 0. ? vec3(1.) : color;
    // Measure the stroke on screen so it stays thin even in profile.
    float pixel = .011;
    #ifdef GL_OES_standard_derivatives
      pixel = clamp(length(vec2(dFdx(edge), dFdy(edge))), .005, .05);
    #endif
    return mix(vec3(.038, .05, .08), fill, smoothstep(.85 * pixel, 1.85 * pixel, abs(edge)));
  }

  void main() {
    if (!gl_FrontFacing) {
      gl_FragColor = vec4(.038, .05, .08, 1.);
      return;
    }
    vec3 n = normalize(normal);
    vec3 base = isFace ? faceColor(local) : color;
    if (painted) {
      vec4 ink = texture2D(paint, local.xy * .5 + .5, -.75);
      base = mix(base, ink.rgb, ink.a * smoothstep(0., .12, local.z));
    }
    float light = dot(n, normalize(vec3(-.52, .82, .94)));
    float lit = smoothstep(-.18, -.03, light);
    vec3 shade = mix(vec3(.75,.80,.91), vec3(1.), lit);
    gl_FragColor = vec4(base * shade * (1. + .055 * light), 1.);
  }`;

const ink = "#0a0d14";

// Trace in the original frame's pixel coordinates; project onto the curved front.
function decal(gl, cx, cy, rx, ry, draw) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 512;
  const ctx = tile.getContext("2d");
  ctx.translate(256, 256);
  ctx.scale(256 / rx, -256 / ry);
  ctx.translate(-cx, -cy);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 2.25;
  ctx.strokeStyle = ink;
  ctx.fillStyle = "#fff";
  draw(ctx);
  const map = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, map);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, tile);
  gl.generateMipmap(gl.TEXTURE_2D);
  return map;
}

function face(ctx, expression) {
  // Only the features are projected; the shader colors the cheeks and chin.
  ctx.save();
  ctx.strokeStyle = "white";
  ctx.lineWidth = 3.2;
  ctx.stroke(new Path2D("M62 24 Q65 20 69 19"));
  ctx.restore();
  const frown = expression === "sad" || expression === "thinking";
  ctx.stroke(new Path2D(frown ? "M96 70 V100 M76 106 Q96 93 116 106" : "M96 70 V109 M60 91 C75 115 117 115 132 91"));
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(96, 0);
    ctx.scale(side, 1);
    ctx.stroke(new Path2D("M26 72 L45 66 M26 79 L48 79 M26 86 L45 90"));
    ctx.beginPath();
    ctx.ellipse(12, 49, 12.4, 18, -0.055, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    if (expression === "blink" || expression === "sad") {
      ctx.stroke(new Path2D(expression === "blink" ? "M5 52 Q11 57 17 52" : "M5 49 Q9 54 17 55"));
    } else {
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.ellipse(8, 51, 4.6, 6.7, 0, 0, 2 * Math.PI);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(7, 49, 1.65, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.restore();
  }
}

function renderer(gl) {
  gl.getExtension("OES_standard_derivatives");
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  const u = {};
  for (const key of ["center", "radius", "rotation", "color", "painted", "isFace", "power", "bend", "outline", "view"]) {
    u[key] = gl.getUniformLocation(program, key);
  }

  const vertices = [];
  const indices = [];
  const rings = 24;
  const slices = 40;
  for (let j = 0; j <= rings; j++) {
    const latitude = (j / rings - 0.5) * Math.PI;
    for (let i = 0; i < slices; i++) {
      const longitude = (i / slices) * 2 * Math.PI;
      vertices.push(Math.cos(latitude) * Math.sin(longitude), Math.sin(latitude), Math.cos(latitude) * Math.cos(longitude));
      if (j === rings) continue;
      const a = j * slices + i;
      const b = j * slices + ((i + 1) % slices);
      indices.push(a, b, a + slices, b, b + slices, a + slices);
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
  const point = gl.getAttribLocation(program, "point");
  gl.vertexAttribPointer(point, 3, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(point);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

  const faces = {};
  for (const expression of ["smile", "blink", "thinking", "sad"]) {
    faces[expression] = decal(gl, 96, 66, 62, 60, (ctx) => face(ctx, expression));
  }
  const nose = decal(gl, 96, 66, 8, 8, (ctx) => {
    ctx.beginPath();
    ctx.arc(93.6, 63, 2.5, 0, 2 * Math.PI);
    ctx.fill();
  });
  const pocket = decal(gl, 96, 150, 42, 38, (ctx) => {
    ctx.beginPath();
    ctx.ellipse(96, 152, 32, 27, 0, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    ctx.stroke(new Path2D("M75 149 H117 C117 176 75 176 75 149Z"));
  });
  const bell = decal(gl, 96, 134, 9, 9, (ctx) => {
    ctx.lineWidth = 1.6;
    ctx.stroke(new Path2D("M86 131 H106 M86 134 H106 M96 137 V143"));
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.ellipse(96, 137, 3.1, 1.8, 0, 0, 2 * Math.PI);
    ctx.fill();
  });

  // Compose yaw, pitch and roll in a column-major rotation matrix.
  function joint(origin, yaw, pitch, roll) {
    const cy = Math.cos(yaw),
      sy = Math.sin(yaw);
    const cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    const cr = Math.cos(roll),
      sr = Math.sin(roll);
    // prettier-ignore
    const m = [
      cy * cr + sy * sp * sr, cp * sr, cy * sp * sr - sy * cr,
      sy * sp * cr - cy * sr, cp * cr, cy * sp * cr + sy * sr,
      sy * cp,                -sp,     cy * cp,
    ];
    function position(x, y, z) {
      return origin.map((v, i) => v + m[i] * x + m[i + 3] * y + m[i + 6] * z);
    }
    function ball(x, y, z, rx, ry, rz, color, map, power = 1, bend = 0) {
      gl.uniform3fv(u.center, position(x, y, z));
      gl.uniformMatrix3fv(u.rotation, false, m);
      gl.uniform3f(u.radius, rx, ry, rz);
      gl.uniform3fv(u.color, color);
      gl.uniform1i(u.painted, !!map);
      gl.uniform1f(u.power, power);
      gl.uniform1f(u.bend, bend);
      if (map) gl.bindTexture(gl.TEXTURE_2D, map);
      gl.uniform1f(u.outline, 0);
      gl.cullFace(gl.BACK);
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
      gl.uniform1f(u.outline, 2.1);
      gl.cullFace(gl.FRONT);
      gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
    }
    return { position, ball };
  }

  const blue = [0.036, 0.55, 0.89];
  const white = [1, 1, 1];
  const red = [0.92, 0.11, 0.08];
  const inkColor = [0.038, 0.05, 0.08];
  // Preserve ink separation head-on, then blend into a shared depth buffer
  // so the torso occludes the bell and the face disappears from behind.
  let separation = 1;
  function layer(index) {
    gl.depthRange((separation * (9 - index)) / 10, 1 - (separation * index) / 10);
  }

  return function draw(state, t, yaw, pitch, azimuth, elevation) {
    // Orbit the whole figure around its vertical axis, then tilt in camera space.
    const ca = Math.cos(azimuth),
      sa = Math.sin(azimuth);
    const ce = Math.cos(elevation),
      se = Math.sin(elevation);
    gl.uniformMatrix3fv(u.view, false, [ca, sa * se, -sa * ce, 0, ce, se, sa, -ca * se, ca * ce]);
    separation = Math.max(0, (ca * ce - 0.8) * 5);
    const running = state.startsWith("run");
    const stride = running ? Math.sin(t * 9) : 0;
    const jump = state === "jumping" ? Math.max(0, Math.sin(t * 5)) : 0;
    const review = state === "review" ? (1 - Math.cos(t * 1.8)) / 2 : 0;
    const bow = state === "failed" ? 0.8 - 0.2 * Math.cos(t * 3) : 0;
    const lean = state === "waiting" ? 0.055 * Math.sin(t * 2) : 0;
    const lift = 3 * Math.abs(stride) + 10 * jump;
    const turn = running ? 0.7 : yaw * 0.75;
    const body = joint([0, lift, 0], turn, 0, 0);
    // The collar is the pivot, not the center of the head. Its local origin
    // stays inside the 60-unit skull for every pose, including side views.
    const collarY = -23 - 3 * jump;
    const headHeight = 59;
    const nod = Math.max(-0.055, Math.min(0.085, pitch + 0.085 * bow + 0.03 * review));
    const skull = joint(body.position(0, collarY, 0), running ? turn : yaw, nod, lean + 0.025 * review);
    const blink = t % 3.8 > 2.48 && t % 3.8 < 2.68;
    const expression = bow ? "sad" : blink ? "blink" : review > 0.72 ? "thinking" : "smile";
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    layer(1);
    body.ball(0, -46, 0, 42, 38, 36, blue, pocket, 0.72);
    body.ball(0, collarY + 6, 0, 33, 13, 32, blue);
    layer(0);
    body.ball(0, -63, -35, 2, 2, 6, inkColor);
    body.ball(0, -63, -43, 7, 7, 7, red);
    layer(3);
    body.ball(0, collarY, 0, 39, 5.7, 38, red, null, 0.65, 5);
    layer(4);
    gl.uniform1i(u.isFace, true);
    skull.ball(0, headHeight, 0, 62, 60, 59, blue, faces[expression], 0.94);
    gl.uniform1i(u.isFace, false);
    layer(5);
    skull.ball(0, headHeight, 64, 8, 8, 8, red, nose);
    layer(6);
    body.ball(0, collarY - 7, 43, 9, 9, 9, [1, 0.82, 0.07], bell);
    for (const side of [-1, 1]) {
      const wave = side === -1 && state === "waving" ? 0.95 + 0.085 * Math.sin(t * 7) : 0;
      const pondering = side === -1 ? review : 0;
      // Reach past the chin in depth so the thinking pose also reads in profile.
      const reach = 30 + 16 * wave + 25 * pondering + 7 * jump + 10 * Math.abs(stride);
      const arm = joint(
        body.position(side * (38 - 8 * pondering), -22 - 8 * pondering, 13 * pondering),
        turn * (1 - pondering),
        side * stride * 1.18 - 1.98 * pondering,
        side * (0.49 + 2.08 * wave + 1.42 * jump - 1.07 * pondering)
      );
      const near = pondering > 0 || (running && side === -1);
      layer(pondering > 0.52 ? 7 : near ? 2 : 0);
      // Extend the sleeve to the center of the hand, even at full reach.
      arm.ball(0, -reach * 0.46, 0, 9.5, reach * 0.54, 10, blue, null, 0.76);
      layer(pondering > 0.52 || wave ? 8 : near ? 3 : running ? 0 : 2);
      arm.ball(0, -reach, 0, 9.5, 10, 10, white);

      // Keep the ankle embedded in the foot. The leg shares the torso's depth
      // layer so its silhouette joins the body instead of drawing a second seam.
      const footX = side * (25 + 4 * jump);
      const footY = -89 + 6 * Math.abs(stride);
      const footZ = 5 + side * stride * 20;
      const hipX = side * 21;
      const hipY = -65;
      const length = Math.hypot(footX - hipX, footY - hipY, footZ);
      const leg = joint(body.position(hipX, hipY, 0), turn, Math.atan2(-footZ, hipY - footY), Math.asin((footX - hipX) / length));
      layer(1);
      leg.ball(0, -length / 2, 0, 14, length / 2, 15, blue, null, 0.7);
      const foot = joint(body.position(footX, footY, footZ), turn, -side * stride * 0.55, side * jump * 0.4);
      layer(2);
      foot.ball(0, 0, 0, 17.5, 7.5, 22, white, null, 0.58);
    }
  };
}

export function createPet(sprite) {
  const canvas = document.createElement("canvas");
  canvas.width = 384;
  // 12 extra units above and below the 208-unit sprite for jumps and tilted feet.
  canvas.height = 464;
  const gl = canvas.getContext("webgl", { alpha: true, antialias: true, powerPreference: "low-power" });
  if (!gl) return;
  const draw = renderer(gl);
  let yaw = 0;
  let pitch = 0;
  let azimuth = 0;
  let elevation = 0;
  let last = -Infinity;
  let start = 0;
  let previous;
  const events = new AbortController();
  let pointer;
  window.addEventListener(
    "pointermove",
    ({ clientX, clientY }) => {
      pointer = { clientX, clientY };
    },
    { signal: events.signal }
  );
  canvas.addEventListener("webglcontextlost", () => {
    events.abort();
    sprite.classList.remove("is-3d");
    canvas.remove();
  });

  return (now, state, still, view) => {
    if (events.signal.aborted) return;
    const changed = azimuth !== view.azimuth || elevation !== view.elevation;
    if (state !== previous) {
      previous = state;
      start = now;
    } else if (!changed && (still || now - last < 1000 / 30 - 1)) return;
    const ease = still || view.active ? 1 : 1 - Math.exp((last - now) / 85);
    azimuth += (view.azimuth - azimuth) * ease;
    elevation += (view.elevation - elevation) * ease;
    if (!view.active && Math.abs(azimuth) + Math.abs(elevation) < 0.001) azimuth = elevation = 0;
    last = now;
    const t = still ? 0 : (now - start) / 1000;
    let targetX = 0;
    let targetY = 0;
    if (pointer && !still && !view.active) {
      const rect = sprite.getBoundingClientRect();
      targetX = Math.atan((pointer.clientX - rect.left - rect.width / 2) / 340) * 0.16;
      targetY = Math.atan((pointer.clientY - rect.top - rect.height / 3) / 400) * 0.035;
    }
    yaw += (targetX - yaw) * 0.16;
    pitch += (targetY - pitch) * 0.16;
    draw(state, t, yaw, pitch, azimuth, elevation);
    if (!canvas.parentNode) {
      sprite.appendChild(canvas);
      sprite.classList.add("is-3d");
    }
  };
}
