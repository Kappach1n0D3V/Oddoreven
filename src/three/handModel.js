import * as THREE from 'three';

function damp(current, target, lambda, dt) {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

function buildFinger({ radius, len1, len2, skinMat, nailMat }) {
  const basePivot = new THREE.Group();

  const knuckle = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.05, 14, 12), skinMat);
  knuckle.castShadow = true;
  basePivot.add(knuckle);

  const seg1 = new THREE.Mesh(new THREE.CapsuleGeometry(radius, len1, 6, 12), skinMat);
  seg1.position.y = len1 * 0.5 + radius * 0.35;
  seg1.castShadow = true;
  basePivot.add(seg1);

  const midPivot = new THREE.Group();
  midPivot.position.y = len1 + radius * 0.65;
  basePivot.add(midPivot);

  const midJoint = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.94, 12, 10), skinMat);
  midPivot.add(midJoint);

  const seg2 = new THREE.Mesh(new THREE.CapsuleGeometry(radius * 0.88, len2, 6, 12), skinMat);
  seg2.position.y = len2 * 0.5 + radius * 0.2;
  seg2.castShadow = true;
  midPivot.add(seg2);

  // Subtle fingernail detail on back/front tip
  const nail = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.15, radius * 1.15, radius * 0.32), nailMat);
  nail.position.set(0, len2 + radius * 0.45, -radius * 0.72);
  midPivot.add(nail);

  return { basePivot, midPivot };
}

/**
 * Articulated 3D hand rig supporting Instructables poses 1..6 + closed fist.
 */
export function createHandRig({ accentColor = 0xf5b82e, mirrored = false } = {}) {
  const root = new THREE.Group();
  const mirrorGroup = new THREE.Group();
  if (mirrored) mirrorGroup.scale.x = -1;
  root.add(mirrorGroup);

  const handPivot = new THREE.Group();
  mirrorGroup.add(handPivot);

  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xf4c398,
    roughness: 0.52,
    metalness: 0.04,
  });
  const palmShadeMat = new THREE.MeshStandardMaterial({
    color: 0xe3aa7d,
    roughness: 0.58,
    metalness: 0.03,
  });
  const nailMat = new THREE.MeshStandardMaterial({
    color: 0xfde4d0,
    roughness: 0.35,
    metalness: 0.05,
  });
  const cuffMat = new THREE.MeshStandardMaterial({
    color: 0x162432,
    roughness: 0.55,
    metalness: 0.2,
  });
  const glowRingMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.55,
    roughness: 0.3,
    metalness: 0.5,
  });

  // Wrist & glowing team cuff
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.52, 20), cuffMat);
  cuff.position.y = -0.78;
  cuff.castShadow = true;
  handPivot.add(cuff);

  const band = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.048, 12, 28), glowRingMat);
  band.rotation.x = Math.PI / 2;
  band.position.y = -0.62;
  handPivot.add(band);

  // Palm body (rounded box + heel cushion)
  const palm = new THREE.Mesh(new THREE.CapsuleGeometry(0.48, 0.48, 8, 18), skinMat);
  palm.scale.set(1.25, 1.0, 0.58);
  palm.position.y = -0.05;
  palm.castShadow = true;
  handPivot.add(palm);

  const palmCrease = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), palmShadeMat);
  palmCrease.scale.set(1.2, 0.9, 0.45);
  palmCrease.position.set(0.05, -0.02, 0.14);
  handPivot.add(palmCrease);

  // Four main fingers (Index -> Pinky)
  const index = buildFinger({ radius: 0.135, len1: 0.44, len2: 0.36, skinMat, nailMat });
  index.basePivot.position.set(-0.4, 0.45, 0.02);
  handPivot.add(index.basePivot);

  const middle = buildFinger({ radius: 0.14, len1: 0.5, len2: 0.4, skinMat, nailMat });
  middle.basePivot.position.set(-0.13, 0.48, 0.03);
  handPivot.add(middle.basePivot);

  const ring = buildFinger({ radius: 0.132, len1: 0.45, len2: 0.36, skinMat, nailMat });
  ring.basePivot.position.set(0.14, 0.45, 0.02);
  handPivot.add(ring.basePivot);

  const pinky = buildFinger({ radius: 0.115, len1: 0.34, len2: 0.28, skinMat, nailMat });
  pinky.basePivot.position.set(0.39, 0.38, 0.0);
  handPivot.add(pinky.basePivot);

  // Thumb pivot
  const thumb = buildFinger({ radius: 0.145, len1: 0.34, len2: 0.28, skinMat, nailMat });
  thumb.basePivot.position.set(-0.56, -0.14, 0.14);
  handPivot.add(thumb.basePivot);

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

    const breathe = state.pose === 'fist' ? 0 : Math.sin(t * 2.4) * 0.03;

    index.basePivot.rotation.x = p.indexCurl + breathe;
    index.midPivot.rotation.x = p.indexCurl * 0.92;
    index.basePivot.rotation.z = p.indexSpread;

    middle.basePivot.rotation.x = p.middleCurl + breathe;
    middle.midPivot.rotation.x = p.middleCurl * 0.92;
    middle.basePivot.rotation.z = p.middleSpread;

    ring.basePivot.rotation.x = p.ringCurl + breathe;
    ring.midPivot.rotation.x = p.ringCurl * 0.92;
    ring.basePivot.rotation.z = p.ringSpread;

    pinky.basePivot.rotation.x = p.pinkyCurl + breathe;
    pinky.midPivot.rotation.x = p.pinkyCurl * 0.92;
    pinky.basePivot.rotation.z = p.pinkySpread;

    thumb.basePivot.rotation.z = p.thumbSpread;
    thumb.basePivot.rotation.x = p.thumbPitch;
    thumb.midPivot.rotation.z = p.thumbCurl * 0.68;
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

  function update(dt, elapsed) {
    const speed = 15;
    for (const key of Object.keys(state.current)) {
      state.current[key] = damp(state.current[key], state.target[key], speed, dt);
    }

    if (state.popPulse > 0) {
      state.popPulse = Math.max(0, state.popPulse - dt * 4.5);
    }

    const scaleBoost = 1 + Math.sin(state.popPulse * Math.PI) * 0.16;
    root.scale.setScalar(scaleBoost);

    if (state.shaking) {
      state.shakePhase += dt * 26;
      handPivot.position.y = Math.sin(state.shakePhase) * 0.36;
      handPivot.rotation.x = Math.sin(state.shakePhase) * 0.25;
    } else {
      handPivot.position.y = damp(handPivot.position.y, Math.sin(elapsed * 2.1 + (mirrored ? 1.4 : 0)) * 0.08, 10, dt);
      handPivot.rotation.x = damp(handPivot.rotation.x, 0, 12, dt);
    }

    const targetGlow = state.lockedGlow ? 1.85 : 0.45;
    glowRingMat.emissiveIntensity = damp(glowRingMat.emissiveIntensity, targetGlow, 10, dt);

    applyPoseAngles(state.current, elapsed);
  }

  function dispose() {
    root.traverse((obj) => {
      if (obj.isMesh) {
        obj.geometry?.dispose();
      }
    });
    skinMat.dispose();
    palmShadeMat.dispose();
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
