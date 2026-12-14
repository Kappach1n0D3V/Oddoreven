import * as THREE from 'three';

function damp(current, target, lambda, dt) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

// Each section is a ring around the local Y axis, from wrist to fingertip.
function loft(profile, material, parent, outline) {
  const sides = 16;
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(profile.length * sides * 3), 3);
  geometry.setAttribute('position', positions);
  const indices = [];
  const rings = profile.map(([y, width, depth = width, z = 0, x = 0], i) => {
    const points = [];
    for (let j = 0; j < sides; j++) {
      const angle = j * Math.PI * 2 / sides;
      const point = new THREE.Vector3(x + width * Math.cos(angle), y, z + depth * Math.sin(angle));
      const a = i * sides + j;
      const b = i * sides + (j + 1) % sides;
      positions.setXYZ(a, point.x, point.y, point.z);
      if (i) indices.push(a - sides, a, b, a - sides, b, b - sides);
      points.push(point);
    }
    return points;
  });
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  parent.add(mesh);
  if (outline) mesh.add(new THREE.Mesh(geometry, outline));
  return { geometry, rings, positions };
}

function buildFinger(parent, x, y, z, radius, length, skin, nailMat, ink, thumb = false) {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  parent.add(pivot);
  const profile = [
    [-0.15, 0], [-0.09, 1.04], [0.08, 1.06], [0.32, 0.94],
    [0.42, 0.97], [0.49, 0.94], [0.63, 0.85], [0.7, 0.87],
    [0.77, 0.84], [0.88, 0.83], [0.94, 0.72], [0.98, 0.47], [1, 0],
  ].map(([t, r]) => [t * length, radius * r, radius * r * 0.94]);
  const { geometry, rings, positions } = loft(profile, skin, pivot, ink);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), length + radius);
  const nail = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), nailMat);
  nail.scale.set(radius * 0.57, length * 0.098, radius * 0.14);
  pivot.add(nail);

  const joint = new THREE.Vector3();
  const point = new THREE.Vector3();
  const axis = new THREE.Vector3(thumb ? 0 : 1, 0, thumb ? -1 : 0);
  const first = length * 0.42;
  const second = length * 0.7;
  let lastCurl = Infinity;
  return (curl, spread, pitch = 0) => {
    pivot.rotation.set(thumb ? pitch : curl * 0.88, 0, spread, 'ZXY');
    if (Math.abs(curl - lastCurl) < 0.001) return;
    lastCurl = curl;
    const bend = thumb ? curl * 0.42 : curl * 1.02;
    const tip = thumb ? 0 : curl * 0.54;
    function deform(v) {
      const t = v.y / length;
      joint.set(0, second, 0);
      v.sub(joint).applyAxisAngle(axis, tip * THREE.MathUtils.smoothstep(t, 0.63, 0.77)).add(joint);
      joint.set(0, first, 0);
      v.sub(joint).applyAxisAngle(axis, bend * THREE.MathUtils.smoothstep(t, 0.32, 0.49)).add(joint);
    }
    let i = 0;
    for (const ring of rings) {
      for (const v of ring) {
        deform(point.copy(v));
        positions.setXYZ(i++, point.x, point.y, point.z);
      }
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    nail.position.set(0, length * 0.865, -radius * 0.74);
    deform(nail.position);
    nail.quaternion.setFromAxisAngle(axis, bend + tip);
  };
}

export function createHandRig({ accentColor = 0xf5b82e, mirrored = false } = {}) {
  const root = new THREE.Group();
  const mirrorGroup = new THREE.Group();
  if (mirrored) mirrorGroup.scale.x = -1;
  root.add(mirrorGroup);

  const handPivot = new THREE.Group();
  mirrorGroup.add(handPivot);

  const ink = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        p.xy += (normalMatrix * normal).xy * .027;
        p.z -= .042;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: 'void main() { gl_FragColor = vec4(.13, .065, .105, 1.); }',
  });
  const skin = new THREE.ShaderMaterial({
    vertexShader: `
      varying vec3 n;
      void main() {
        n = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 n;
      void main() {
        vec3 normal = normalize(n);
        float light = dot(normal, normalize(vec3(-.4, .82, .62)));
        vec3 color = mix(vec3(.57,.235,.235), vec3(.88,.445,.34), smoothstep(-.48,-.41,light));
        color = mix(color,vec3(1.,.715,.54),smoothstep(.08,.13,light));
        color = mix(color,vec3(1.,.885,.725),smoothstep(.81,.86,light));
        color += vec3(.19,.115,.06) * (1.-smoothstep(.05,.27,normal.z));
        gl_FragColor = vec4(color,1.);
      }`,
  });
  const nailMat = new THREE.MeshBasicMaterial({ color: 0xffdfca, toneMapped: false });
  const creaseMat = new THREE.MeshBasicMaterial({ color: 0xba5940, toneMapped: false });
  const cuffMat = new THREE.MeshStandardMaterial({ color: 0x192342, roughness: 0.65 });
  const glowRingMat = new THREE.MeshStandardMaterial({
    color: accentColor, emissive: accentColor, emissiveIntensity: 0.45,
  });
  loft([
    [-0.85, 0, 0], [-0.81, 0.33, 0.22], [-0.5, 0.35, 0.24],
    [-0.34, 0.46, 0.29, 0, -0.025], [-0.12, 0.56, 0.315, 0, -0.025],
    [0.16, 0.555, 0.26], [0.36, 0.54, 0.21], [0.46, 0.48, 0.16],
    [0.51, 0.32, 0.115], [0.53, 0, 0],
  ], skin, handPivot, ink);

  for (const points of [
    [[-0.29, 0.115, 0.237], [-0.01, 0.2, 0.276], [0.31, 0.19, 0.217]],
    [[-0.33, 0.03, 0.248], [-0.095, -0.05, 0.349], [-0.075, -0.28, 0.3]],
  ]) {
    const curve = new THREE.QuadraticBezierCurve3(...points.map(v => new THREE.Vector3(...v)));
    handPivot.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.012, 5), creaseMat));
  }

  loft([
    [-1.14, 0, 0], [-1.12, 0.45, 0.35], [-1.05, 0.49, 0.39],
    [-0.65, 0.445, 0.345], [-0.55, 0.46, 0.36], [-0.51, 0.34, 0.24],
  ], cuffMat, handPivot, ink);
  for (const [y, r, height] of [[-1.025, 0.496, 0.11], [-0.89, 0.482, 0.04], [-0.59, 0.47, 0.065]]) {
    loft([[y - height / 2, r, r - 0.1], [y + height / 2, r, r - 0.1]], glowRingMat, handPivot);
  }
  const bolt = new THREE.Shape();
  bolt.moveTo(0.025, 0.2);
  for (const [x, y] of [[-0.15, -0.03], [-0.025, -0.03], [-0.08, -0.2], [0.16, 0.055], [0.03, 0.055], [0.1, 0.2]]) bolt.lineTo(x, y);
  const badge = new THREE.Mesh(new THREE.ShapeGeometry(bolt), glowRingMat);
  badge.position.set(0, -0.77, 0.395);
  handPivot.add(badge);

  const index = buildFinger(handPivot, -0.407, 0.39, 0, 0.143, 1.01, skin, nailMat, ink);
  const middle = buildFinger(handPivot, -0.13, 0.435, 0.01, 0.145, 1.1, skin, nailMat, ink);
  const ring = buildFinger(handPivot, 0.145, 0.41, 0, 0.139, 1, skin, nailMat, ink);
  const pinky = buildFinger(handPivot, 0.394, 0.34, 0, 0.122, 0.84, skin, nailMat, ink);
  const thumb = buildFinger(handPivot, -0.4, -0.23, 0.19, 0.171, 0.8, skin, nailMat, ink, true);

  const state = {
    pose: 'fist',
    lockedGlow: false,
    shakePhase: 0,
    shaking: false,
    popPulse: 0,
    // Target joint angles
    target: getPoseTargets('fist'),
    current: getPoseTargets('fist'),
  };

  function getPoseTargets(pose) {
    // Curl: 0 = straight, ~1.45 = curled into palm; spread: Z tilt
    switch (Number(pose) || pose) {
      case 1:
        return {
          handRoll: 0.06,
          handYaw: 0.18,
          indexCurl: 0.05, indexSpread: 0.04,
          middleCurl: 1.52, middleSpread: 0,
          ringCurl: 1.54, ringSpread: 0,
          pinkyCurl: 1.54, pinkySpread: 0,
          thumbCurl: 0.95, thumbSpread: -0.78, thumbPitch: 0.5,
        };
      case 2:
        return {
          handRoll: 0.04,
          handYaw: 0.15,
          indexCurl: 0.05, indexSpread: 0.18,
          middleCurl: 0.05, middleSpread: -0.16,
          ringCurl: 1.54, ringSpread: 0,
          pinkyCurl: 1.54, pinkySpread: 0,
          thumbCurl: 0.98, thumbSpread: -0.78, thumbPitch: 0.5,
        };
      case 3:
        // Instructables 3: middle, ring, pinky extended; index curled to thumb
        return {
          handRoll: -0.04,
          handYaw: 0.12,
          indexCurl: 1.4, indexSpread: -0.05,
          middleCurl: 0.05, middleSpread: 0.12,
          ringCurl: 0.05, ringSpread: 0.0,
          pinkyCurl: 0.08, pinkySpread: -0.14,
          thumbCurl: 0.9, thumbSpread: -0.68, thumbPitch: 0.45,
        };
      case 4:
        return {
          handRoll: 0,
          handYaw: 0.12,
          indexCurl: 0.05, indexSpread: 0.11,
          middleCurl: 0.05, middleSpread: 0.03,
          ringCurl: 0.06, ringSpread: -0.04,
          pinkyCurl: 0.09, pinkySpread: -0.12,
          thumbCurl: 1.08, thumbSpread: -0.92, thumbPitch: 0.62,
        };
      case 5:
        return {
          handRoll: 0,
          handYaw: 0.1,
          indexCurl: 0.05, indexSpread: 0.15,
          middleCurl: 0.05, middleSpread: 0.04,
          ringCurl: 0.05, ringSpread: -0.06,
          pinkyCurl: 0.08, pinkySpread: -0.18,
          thumbCurl: 0.12, thumbSpread: 0.72, thumbPitch: 0.12,
        };
      case 6:
        // Instructables 6: clenched fist turned horizontally with thumb extended straight up
        return {
          handRoll: -1.48,
          handYaw: 0.22,
          indexCurl: 1.55, indexSpread: 0,
          middleCurl: 1.55, middleSpread: 0,
          ringCurl: 1.55, ringSpread: 0,
          pinkyCurl: 1.55, pinkySpread: 0,
          thumbCurl: 0.06, thumbSpread: 1.38, thumbPitch: 0.14,
        };
      case 'fist':
      default:
        return {
          handRoll: 0.08,
          handYaw: 0.2,
          indexCurl: 1.55, indexSpread: 0,
          middleCurl: 1.55, middleSpread: 0,
          ringCurl: 1.55, ringSpread: 0,
          pinkyCurl: 1.55, pinkySpread: 0,
          thumbCurl: 0.96, thumbSpread: -0.82, thumbPitch: 0.54,
        };
    }
  }

  function applyPoseAngles(p, t) {
    handPivot.rotation.z = p.handRoll;
    handPivot.rotation.y = p.handYaw + Math.sin(t * 1.4) * 0.05;

    index(p.indexCurl, p.indexSpread);
    middle(p.middleCurl, p.middleSpread);
    ring(p.ringCurl, p.ringSpread);
    pinky(p.pinkyCurl, p.pinkySpread);
    const tuck = THREE.MathUtils.smoothstep(-p.thumbSpread, 0, 0.65);
    thumb(p.thumbCurl, p.thumbSpread - tuck * 0.4, p.thumbPitch + tuck * 0.17);
  }

  function setPose(pose, { pop = false } = {}) {
    if (state.pose !== pose) {
      state.pose = pose;
      state.target = getPoseTargets(pose);
      if (pop) state.popPulse = 1;
    }
  }

  function setLocked(locked) {
    state.lockedGlow = Boolean(locked);
  }

  function setShaking(shaking) {
    if (shaking && !state.shaking) {
      state.shakePhase = 0;
    }
    state.shaking = Boolean(shaking);
  }

  function update(dt, elapsed, motion = 1) {
    for (const key in state.current) {
      state.current[key] = motion ? damp(state.current[key], state.target[key], 18, dt) : state.target[key];
    }
    state.popPulse = Math.max(0, state.popPulse - dt * 3.2);
    const pop = Math.sin(state.popPulse * Math.PI) * motion;
    root.scale.setScalar(1 + pop * 0.08);
    state.shakePhase = Math.min(1, state.shakePhase + dt / 0.36);
    const beat = state.shaking ? Math.sin(state.shakePhase * Math.PI * 4) : 0;
    const idle = Math.sin(elapsed * 2.1 + (mirrored ? 1.4 : 0)) * 0.055;
    handPivot.position.set(
      motion * (beat * 0.08 + pop * 0.13),
      motion * (idle + beat * 0.22 + pop * 0.09),
      motion * (pop * 0.35 - Math.abs(beat) * 0.14),
    );
    handPivot.rotation.x = motion * (beat * 0.32 - pop * 0.13);
    glowRingMat.emissiveIntensity = damp(glowRingMat.emissiveIntensity,
      state.lockedGlow ? 1.85 : 0.45 + pop * 1.6, 12, dt);
    applyPoseAngles(state.current, elapsed);
  }

  function dispose() {
    root.traverse((obj) => {
      if (obj.isMesh) {
        obj.geometry?.dispose();
      }
    });
    skin.dispose();
    ink.dispose();
    creaseMat.dispose();
    nailMat.dispose();
    cuffMat.dispose();
    glowRingMat.dispose();
  }

  return {
    group: root,
    setPose,
    setLocked,
    setShaking,
    update,
    dispose,
  };
}
