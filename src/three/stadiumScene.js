import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  createStandTexture,
  createPitchTexture,
  createCoinFaceTexture,
  createCricketBallTexture,
  createSoftGlowTexture,
} from './textures.js';
import { createHandRig } from './handModel.js';

function damp(a, b, lambda, dt) {
  return THREE.MathUtils.lerp(a, b, 1 - Math.exp(-lambda * dt));
}

/**
 * Unified Three.js Stadium, Articulated 3D Hands, Coin Toss, Bat, Stumps & Particle FX stage.
 * Moves its single WebGL canvas cleanly between full-screen backdrop (Home/Lobby)
 * and the interactive Match Duel Arena slot.
 */
export class Stadium3DStage {
  constructor() {
    this.supported = true;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.motionScale = this.reducedMotion ? 0.25 : 1;

    this.hostContainer = null;
    this.resizeObserver = null;
    this.sceneMode = 'HOME'; // 'HOME' | 'LOBBY' | 'TOSS' | 'MATCH' | 'VICTORY'

    this.pointerOffset = { x: 0, y: 0 };
    this.pointerTarget = { x: 0, y: 0 };
    this.isDragging = false;
    this.dragStart = { x: 0, y: 0 };

    this.cameraShake = 0;
    this.targetPos = new THREE.Vector3();
    this.targetLook = new THREE.Vector3();
    this.camPosCurrent = new THREE.Vector3(0, 7.5, 14.5);
    this.camLookCurrent = new THREE.Vector3(0, 1.4, 0);

    // Sub-animation states
    this.coinState = {
      visible: false,
      flipping: false,
      elapsed: 0,
      duration: 0.56,
      startRotX: 0,
      targetRotX: 0,
      winnerParity: 'ODD',
    };

    this.ballFlight = {
      active: false,
      elapsed: 0,
      duration: 1.0,
      kind: 'runs', // 'runs' | 'four' | 'six' | 'out'
      runs: 1,
      hitDone: false,
    };

    this.stumpPhysics = {
      scattered: false,
      resetTimer: 0,
      pieces: [],
    };

    this.particles = [];
    this.dummy = new THREE.Object3D();

    this._initRendererAndScene();
  }

  _initRendererAndScene() {
    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      this.supported = false;
      return;
    }

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.className = 'stadium-3d-canvas';

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x142746);
    this.scene.fog = new THREE.FogExp2(0x142746, 0.012);

    this.camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.1, 160);
    this.camera.position.copy(this.camPosCurrent);

    this.timer = new THREE.Timer();
    this.timer.connect(document);

    this._buildLights();
    this._buildStadium();
    this._buildWicketsAndBat();
    this._buildCricketBall();
    this._buildCoin();
    this._buildHands();
    this._buildParticlePool();

    this._bindCanvasInteraction();
    this.renderer.setAnimationLoop(() => this._tick());
  }

  _buildLights() {
    const hemi = new THREE.HemisphereLight(0xd8eaff, 0x66546e, 1.25);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5dc, 2.05);
    keyLight.position.set(4, 16, 8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 45;
    keyLight.shadow.camera.left = -10;
    keyLight.shadow.camera.right = 10;
    keyLight.shadow.camera.top = 10;
    keyLight.shadow.camera.bottom = -10;
    keyLight.shadow.normalBias = 0.03;
    this.scene.add(keyLight);

    const rimLeft = new THREE.PointLight(0xf5b82e, 32, 25, 2);
    rimLeft.position.set(-5, 4.5, 3);
    this.scene.add(rimLeft);

    const rimRight = new THREE.PointLight(0x38bdf8, 32, 25, 2);
    rimRight.position.set(5, 4.5, 3);
    this.scene.add(rimRight);

    this.flashLight = new THREE.PointLight(0x22c55e, 0, 22, 2);
    this.flashLight.position.set(0, 3.8, 0);
    this.scene.add(this.flashLight);
  }

  _buildStadium() {
    const pitchTex = createPitchTexture();
    const field = new THREE.Mesh(
      new THREE.CircleGeometry(24, 64),
      new THREE.MeshStandardMaterial({
        map: pitchTex,
        roughness: 0.88,
        metalness: 0.04,
      }),
    );
    field.rotation.x = -Math.PI / 2;
    field.receiveShadow = true;
    this.scene.add(field);

    // Boundary rope ring
    const boundary = new THREE.Mesh(
      new THREE.TorusGeometry(20.5, 0.065, 10, 80),
      new THREE.MeshStandardMaterial({
        color: 0xf5b82e,
        emissive: 0xf5b82e,
        emissiveIntensity: 0.35,
        roughness: 0.4,
      }),
    );
    boundary.rotation.x = Math.PI / 2;
    boundary.position.y = 0.12;
    this.scene.add(boundary);

    const stands = new THREE.Mesh(
      new THREE.CylinderGeometry(28, 22, 5.4, 96, 1, true),
      new THREE.MeshBasicMaterial({ map: createStandTexture(), side: THREE.BackSide, toneMapped: false }),
    );
    stands.position.y = 2.65;
    this.scene.add(stands);

    const glow = createSoftGlowTexture();
    const mastMat = new THREE.MeshStandardMaterial({ color: 0x395377 });
    const bulbs = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), 8 * 36,
    );
    this.scene.add(bulbs);
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < 8; i++) {
      const angle = (i + 0.5) * Math.PI / 4;
      const tower = new THREE.Group();
      tower.position.set(Math.sin(angle) * 28, 0, Math.cos(angle) * 28);
      tower.rotation.y = angle + Math.PI;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.28, 7, 8), mastMat);
      mast.position.y = 3.5;
      const bank = new THREE.Mesh(new THREE.BoxGeometry(3.65, 1.6, 0.2), mastMat);
      bank.position.y = 6.95;
      tower.add(mast, bank);
      tower.updateMatrix();
      for (let j = 0; j < 36; j++) {
        matrix.makeTranslation((j % 9 - 4) * 0.39, 6.38 + Math.floor(j / 9) * 0.38, 0.13);
        bulbs.setMatrixAt(i * 36 + j, matrix.premultiply(tower.matrix));
      }
      for (const size of [5, 14]) {
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({
          map: glow, color: 0x90dfff, opacity: size === 5 ? 0.85 : 0.32,
          blending: THREE.AdditiveBlending, depthWrite: false,
        }));
        halo.position.set(0, 6.95, 1.1);
        halo.scale.set(size, size * 0.74, 1);
        tower.add(halo);
      }
      this.scene.add(tower);
    }

    this.crowdInstanced = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      320,
    );
    this.crowdBase = Array.from({ length: 320 }, (_, i) => {
      const angle = i * 2.4;
      const y = 0.9 + Math.random() * 3.9;
      const r = 21.7 + y * 1.1;
      return { x: Math.sin(angle) * r, y, z: Math.cos(angle) * r, angle, phase: Math.random() * 6.28 };
    });
    this.crowdInstanced.frustumCulled = false;
    this.crowdInstanced.count = 0;
    this.scene.add(this.crowdInstanced);
  }

  _buildWicketsAndBat() {
    this.stumpsGroup = new THREE.Group();
    this.stumpsGroup.position.set(0, 0, -1.65);
    this.scene.add(this.stumpsGroup);

    const woodMat = new THREE.MeshStandardMaterial({ color: 0xe3ba7c, roughness: 0.52, metalness: 0.08 });
    const bailMat = new THREE.MeshStandardMaterial({ color: 0xf7dca9, roughness: 0.45 });

    const stumpOffsets = [-0.26, 0, 0.26];
    stumpOffsets.forEach((sx) => {
      const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 1.35, 12), woodMat);
      const restPos = new THREE.Vector3(sx, 0.675, 0);
      stump.position.copy(restPos);
      stump.castShadow = true;
      this.stumpsGroup.add(stump);
      this.stumpPhysics.pieces.push({
        mesh: stump,
        restPos,
        restRot: new THREE.Euler(0, 0, 0),
        vel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
      });
    });

    [-0.13, 0.13].forEach((bx) => {
      const bail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.24, 10), bailMat);
      const restPos = new THREE.Vector3(bx, 1.38, 0);
      const restRot = new THREE.Euler(0, 0, Math.PI / 2);
      bail.position.copy(restPos);
      bail.rotation.copy(restRot);
      bail.castShadow = true;
      this.stumpsGroup.add(bail);
      this.stumpPhysics.pieces.push({
        mesh: bail,
        restPos,
        restRot,
        vel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
      });
    });

    // Willow Cricket Bat resting near crease
    this.batPivot = new THREE.Group();
    this.batPivot.position.set(-0.62, 1.45, -0.8);
    this.batPivot.rotation.set(0.25, 0.3, -0.35);
    this.scene.add(this.batPivot);

    const willowMat = new THREE.MeshStandardMaterial({ color: 0xe8c589, roughness: 0.45, metalness: 0.05 });
    const gripMat = new THREE.MeshStandardMaterial({ color: 0x036452, roughness: 0.7 });

    const blade = new THREE.Mesh(new RoundedBoxGeometry(0.36, 1.28, 0.14, 2, 0.05), willowMat);
    blade.position.y = -0.82;
    blade.castShadow = true;
    this.batPivot.add(blade);
    const label = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.36, 0.145), gripMat);
    label.position.y = -0.48;
    this.batPivot.add(label);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.055, 0.15), bailMat);
    stripe.position.y = -0.55;
    stripe.rotation.z = 0.25;
    this.batPivot.add(stripe);

    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.56, 12), gripMat);
    handle.position.y = 0.05;
    this.batPivot.add(handle);
  }

  _buildCricketBall() {
    const ballTex = createCricketBallTexture();
    this.cricketBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 24, 18),
      new THREE.MeshStandardMaterial({
        map: ballTex,
        roughness: 0.28,
        metalness: 0.12,
      }),
    );
    this.cricketBall.castShadow = true;
    this.cricketBall.position.set(0, 1.15, 0.2);
    this.scene.add(this.cricketBall);
    this.trail = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 8, 6),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false }),
      20,
    );
    this.trail.frustumCulled = false;
    this.trail.count = 0;
    this.scene.add(this.trail);
    this.ballShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: createSoftGlowTexture(), transparent: true, color: 0x110915, depthWrite: false }),
    );
    this.ballShadow.rotation.x = -Math.PI / 2;
    this.scene.add(this.ballShadow);
  }

  _buildCoin() {
    const oddTex = createCoinFaceTexture({
      label: 'ODD',
      sub: '3 · 5 · 7 · 9 · 11',
      primary: '#ffd35c',
      secondary: '#c47f14',
      ink: '#241402',
    });
    const evenTex = createCoinFaceTexture({
      label: 'EVEN',
      sub: '2 · 4 · 6 · 8 · 10 · 12',
      primary: '#bae6fd',
      secondary: '#0284c7',
      ink: '#071b2b',
    });

    const sideMat = new THREE.MeshStandardMaterial({
      color: 0xf5b82e,
      metalness: 0.85,
      roughness: 0.22,
    });
    const topMat = new THREE.MeshStandardMaterial({
      map: oddTex,
      metalness: 0.16,
      roughness: 0.26,
    });
    const botMat = new THREE.MeshStandardMaterial({
      map: evenTex,
      metalness: 0.16,
      roughness: 0.26,
    });

    this.coinGroup = new THREE.Group();
    this.coinGroup.position.set(0, 1.9, 0.35);

    // Cylinder materials order: [side, top (+Y = ODD), bottom (-Y = EVEN)]
    this.coinMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.86, 0.86, 0.12, 48),
      [sideMat, topMat, botMat],
    );
    this.coinMesh.rotation.set(1.35, Math.PI / 2, 0);
    this.coinMesh.castShadow = true;
    this.coinGroup.add(this.coinMesh);

    const edgeRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.86, 0.065, 12, 48),
      sideMat,
    );
    edgeRim.rotation.x = Math.PI / 2;
    this.coinMesh.add(edgeRim);

    this.coinGroup.visible = false;
    this.scene.add(this.coinGroup);
  }

  _buildHands() {
    this.leftHand = createHandRig({ accentColor: 0xf5b82e, mirrored: false });
    this.leftHand.group.position.set(-2.35, 1.55, 0.6);
    this.leftHand.group.rotation.y = 0.28;
    this.scene.add(this.leftHand.group);

    this.rightHand = createHandRig({ accentColor: 0x38bdf8, mirrored: true });
    this.rightHand.group.position.set(2.35, 1.55, 0.6);
    this.rightHand.group.rotation.y = -0.28;
    this.scene.add(this.rightHand.group);
  }

  _buildParticlePool() {
    const poolSize = 140;
    this.particleInstanced = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.052, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      poolSize,
    );
    this.particleInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < poolSize; i += 1) {
      this.particleInstanced.setMatrixAt(i, this.zeroMat);
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        life: 0,
        maxLife: 1,
        color: new THREE.Color(0xf5b82e),
      });
    }
    this.particleInstanced.frustumCulled = false;
    this.scene.add(this.particleInstanced);
  }

  _spawnBurst({ origin, count = 36, colors = [0xf5b82e, 0x22c55e, 0xffffff], speed = 7.5 }) {
    if (!this.motionScale) return;
    let spawned = 0;
    for (const p of this.particles) {
      if (p.active) continue;
      p.active = true;
      p.pos.copy(origin);
      const theta = Math.random() * Math.PI * 2;
      const elev = 0.3 + Math.random() * 0.9;
      const spd = speed * (0.45 + Math.random() * 0.75);
      p.vel.set(Math.cos(theta) * spd * 0.85, elev * spd, Math.sin(theta) * spd * 0.85);
      p.rot.set(Math.random() * 6, Math.random() * 6, 0);
      p.life = 0;
      p.maxLife = 0.8 + Math.random() * 0.7;
      p.color.setHex(colors[spawned % colors.length]);
      spawned += 1;
      if (spawned >= count) break;
    }
  }

  _bindCanvasInteraction() {
    const el = this.renderer.domElement;
    el.style.touchAction = 'pan-y';

    el.addEventListener('pointerdown', (e) => {
      this.isDragging = true;
      this.dragStart = { x: e.clientX, y: e.clientY };
    });

    window.addEventListener('pointermove', (e) => {
      if (this.isDragging) {
        const dx = (e.clientX - this.dragStart.x) / 180;
        const dy = (e.clientY - this.dragStart.y) / 180;
        this.pointerTarget.x = THREE.MathUtils.clamp(dx, -0.9, 0.9);
        this.pointerTarget.y = THREE.MathUtils.clamp(dy, -0.5, 0.5);
      } else if (this.hostContainer && e.pointerType === 'mouse') {
        const rect = this.hostContainer.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
          const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
          this.pointerTarget.x = THREE.MathUtils.clamp(nx * 0.35, -0.45, 0.45);
          this.pointerTarget.y = THREE.MathUtils.clamp(ny * 0.2, -0.25, 0.25);
        }
      }
    });

    window.addEventListener('pointerup', () => {
      this.isDragging = false;
      this.pointerTarget.x = 0;
      this.pointerTarget.y = 0;
    });
  }

  mountTo(containerEl) {
    if (!this.supported || !containerEl) return;
    if (this.hostContainer === containerEl && this.renderer.domElement.parentElement === containerEl) {
      this._handleResize();
      return;
    }

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }

    this.hostContainer = containerEl;
    containerEl.appendChild(this.renderer.domElement);
    this.resizeObserver = new ResizeObserver(() => this._handleResize());
    this.resizeObserver.observe(containerEl);
    this._handleResize();
  }

  _handleResize() {
    if (!this.supported || !this.hostContainer) return;
    const width = Math.max(1, this.hostContainer.clientWidth);
    const height = Math.max(1, this.hostContainer.clientHeight);
    this.camera.aspect = width / height;
    const halfHeight = Math.max(0.32, 0.6 / this.camera.aspect);
    this.camera.fov = this.hostContainer.id === 'arena-3d-slot'
      ? THREE.MathUtils.radToDeg(2 * Math.atan(halfHeight))
      : 44;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  setMotionEnabled(enabled) {
    this.motionScale = enabled && !this.reducedMotion ? 1 : 0;
    if (!this.motionScale && this.supported) {
      this.flashLight.intensity = 0;
      this._resetStumpsImmediate();
      for (const p of this.particles) p.life = p.maxLife;
    }
  }

  /**
   * Syncs 3D scene visuals with the current game screen & match state.
   */
  syncFromViewModel(vm) {
    if (!this.supported) return;

    if (vm.screen !== 'MATCH' || !vm.match) {
      this.sceneMode = vm.screen === 'ROOM_LOBBY' ? 'LOBBY' : 'HOME';
      this.coinState.visible = false;
      this.coinState.flipping = false;
      this.coinGroup.visible = false;
      this.leftHand.group.visible = false;
      this.rightHand.group.visible = false;
      this.stumpsGroup.visible = true;
      this.cricketBall.visible = true;
      this.ballFlight.active = false;
      this.batPivot.visible = true;
      this._resetStumpsImmediate();
      return;
    }

    if (this.sceneMode === 'HOME' || this.sceneMode === 'LOBBY') {
      this.camPosCurrent.set(0, 3.2, this.motionScale ? 9 : 7.6);
      this.camLookCurrent.set(0, 1.58, 0.2);
    }
    const m = vm.match;
    const phase = m.phase;
    this.leftHand.group.visible = true;
    this.rightHand.group.visible = true;

    const isTossFlow =
      phase === 'TOSS_CALL' || phase === 'TOSS_THROW' || phase === 'BAT_BOWL_CHOICE';
    this.sceneMode = phase === 'MATCH_OVER' ? 'VICTORY' : isTossFlow ? 'TOSS' : 'MATCH';

    // Coin visibility during toss & bat/bowl reveal
    if (isTossFlow) {
      this.ballFlight.active = false;
      this.coinState.visible = true;
      this.coinGroup.visible = true;
    } else {
      this.coinState.visible = false;
      this.coinState.flipping = false;
      this.coinGroup.visible = false;
    }

    // Bat visible during innings
    this.stumpsGroup.visible = !isTossFlow;
    this.batPivot.visible = !isTossFlow;
    this.cricketBall.visible = !isTossFlow && this.ballFlight.active;
    if (phase === 'TOSS_CALL') this.coinMesh.rotation.x = 1.35;

    // Hands poses & lock/shake state
    this.leftHand.setLocked(vm.localLocked);
    this.rightHand.setLocked(vm.remoteLocked);
    this.leftHand.setShaking(vm.shakingHands);
    this.rightHand.setShaking(vm.shakingHands);

    const isPlayableRound =
      phase === 'TOSS_THROW' || phase === 'INNINGS_1' || phase === 'INNINGS_2';

    if (vm.shakingHands) {
      this.leftHand.setPose('fist');
      this.rightHand.setPose('fist');
    } else if (isPlayableRound && (vm.localLocked || vm.remoteLocked)) {
      this.leftHand.setPose(vm.localLocked ? vm.localPickValue : 'fist');
      this.rightHand.setPose('fist');
    } else if (m.lastEvent && (m.lastEvent.kind === 'BALL' || m.lastEvent.kind === 'TOSS')) {
      const myVal = vm.mySide === 'host' ? m.lastEvent.hostNum : m.lastEvent.guestNum;
      const oppVal = vm.opponentSide === 'host' ? m.lastEvent.hostNum : m.lastEvent.guestNum;
      this.leftHand.setPose(myVal, { pop: true });
      this.rightHand.setPose(oppVal, { pop: true });
    } else {
      this.leftHand.setPose('fist');
      this.rightHand.setPose('fist');
    }
  }

  /**
   * Launches the 3D Gold Coin toss animation landing on ODD (+Y) or EVEN (-Y).
   */
  triggerCoinToss({ parity = 'ODD' } = {}) {
    if (!this.supported) return;
    this.coinState.visible = true;
    this.coinGroup.visible = true;
    this.coinState.flipping = true;
    this.coinState.elapsed = 0;
    this.coinState.winnerParity = parity;
    this.coinState.startRotX = this.coinMesh.rotation.x;
    const landTilt = parity === 'ODD' ? 1.35 : Math.PI + 1.35;
    const baseTurns = Math.ceil(this.coinState.startRotX / (Math.PI * 2)) * (Math.PI * 2);
    this.coinState.targetRotX = baseTurns + Math.PI * 2 + landTilt;
  }

  /**
   * Triggers 3D cricket ball & bat / wicket-shatter physics on each ball outcome.
   */
  triggerBallOutcome({ isOut = false, runsScored = 1 } = {}) {
    if (!this.supported) return;
    this._resetStumpsImmediate();

    this.ballFlight.active = true;
    this.ballFlight.elapsed = 0;
    this.ballFlight.hitDone = false;
    this.ballFlight.runs = runsScored;

    this.ballFlight.kind = isOut ? 'out' : runsScored === 6 ? 'six' : runsScored === 4 ? 'four' : 'runs';
    this.ballFlight.duration = isOut ? 0.92 : runsScored === 6 ? 1.16 : 1;
    this.trail.material.color.setHex(isOut ? 0xff4235 : runsScored === 6 ? 0xffc12e : 0x93fff1);
  }

  triggerVictoryFireworks() {
    if (!this.supported) return;
    this._spawnBurst({
      origin: new THREE.Vector3(0, 2.4, 0),
      count: 65,
      colors: [0xf5b82e, 0x22c55e, 0x38bdf8, 0xffffff],
      speed: 9.5,
    });
  }

  _scatterStumps() {
    this.stumpPhysics.scattered = true;
    this.stumpPhysics.resetTimer = 1.6;
    this.stumpPhysics.pieces.forEach((p, idx) => {
      const spreadX = (idx - 2) * 1.4 + (Math.random() - 0.5) * 1.6;
      p.vel.set(spreadX, 3.5 + Math.random() * 3.5, -2.5 - Math.random() * 3.0);
      p.angVel.set(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 14,
      );
    });
  }

  _resetStumpsImmediate() {
    this.stumpPhysics.scattered = false;
    this.stumpPhysics.resetTimer = 0;
    for (const p of this.stumpPhysics.pieces) {
      p.mesh.position.copy(p.restPos);
      p.mesh.rotation.copy(p.restRot);
      p.vel.set(0, 0, 0);
      p.angVel.set(0, 0, 0);
    }
  }

  _updateCoin(dt, elapsed) {
    if (!this.coinState.visible) return;
    if (this.coinState.flipping) {
      this.coinState.elapsed += this.motionScale ? dt : this.coinState.duration;
      const t = Math.min(1, this.coinState.elapsed / this.coinState.duration);
      // Smooth ease-out rotation + parabolic vertical launch
      const eased = 1 - Math.pow(1 - t, 3);
      this.coinMesh.rotation.x = THREE.MathUtils.lerp(
        this.coinState.startRotX,
        this.coinState.targetRotX,
        eased,
      );
      this.coinMesh.rotation.z = Math.sin(t * Math.PI * 2) * 0.25;
      this.coinGroup.position.y = 1.85 + 4 * t * (1 - t) * 0.95 * this.motionScale;
      if (t >= 1) {
        this.coinState.flipping = false;
        this.flashLight.color.setHex(this.coinState.winnerParity === 'ODD' ? 0xf5b82e : 0x38bdf8);
        this.flashLight.intensity = 28 * this.motionScale;
        this._spawnBurst({
          origin: new THREE.Vector3(0, 2.0, 0.35),
          count: 34,
          colors: this.coinState.winnerParity === 'ODD' ? [0xf5b82e, 0xffffff] : [0x38bdf8, 0xffffff],
          speed: 6.8,
        });
      }
    } else {
      this.coinGroup.position.y = 1.85 + Math.sin(elapsed * 2.6) * 0.14 * this.motionScale;
      this.coinGroup.rotation.y = Math.sin(elapsed * 1.7) * 0.24 * this.motionScale;
      this.coinMesh.rotation.z = damp(this.coinMesh.rotation.z, 0, 8, dt);
    }
  }

  _ballPosition(time, pos) {
    const { kind, runs, duration } = this.ballFlight;
    const out = kind === 'out';
    const contact = out ? 0.4 : 0.32;
    if (time <= contact) {
      const t = time / contact;
      // Pitch bounce, then rise into the blade or middle stump.
      const h = t < 0.6 ? 1.25 * (1 - (t / 0.6) ** 2) : 0.6 * (1 - ((1 - t) / 0.4) ** 2);
      return pos.set(0.45 * (1 - t), 0.22 + h, THREE.MathUtils.lerp(3.6, out ? -1.4 : -0.35, t));
    }
    const progress = (time - contact) / (duration - contact);
    const t = out ? progress : progress * (0.38 + 0.62 * progress);
    if (out) return pos.set(1.9 * t, 0.82 + 1.8 * t - 2.4 * t * t, -1.4 - 4 * t);
    const six = kind === 'six';
    const side = runs % 2 ? -1 : 1;
    const distance = six || kind === 'four' ? 21 : 8 + runs;
    const height = six ? 6.6 : kind === 'four' ? 0.55 : 1.65;
    return pos.set(side * distance * t * 0.93, 0.82 - 0.6 * t + height * 4 * t * (1 - t), -0.35 + t * 3);
  }

  _updateBallAndBat(dt, elapsed) {
    const f = this.ballFlight;
    const ball = this.cricketBall;
    const home = this.sceneMode === 'HOME' || this.sceneMode === 'LOBBY';
    ball.visible = home || (f.active && !!this.motionScale);
    this.ballShadow.visible = ball.visible;
    this.trail.count = 0;
    let swing = 0;
    if (home) {
      const a = elapsed * 0.75;
      ball.position.set(Math.cos(a) * 2.2, 1.25 + Math.sin(elapsed * 2.2) * 0.28, Math.sin(a) * 2.2);
      ball.rotation.set(elapsed * 3.5, elapsed * 2.2, 0);
    } else if (f.active) {
      f.elapsed = Math.min(f.elapsed + dt, f.duration);
      const out = f.kind === 'out';
      const contact = out ? 0.4 : 0.32;
      const t = f.elapsed;
      if (!out) {
        const smooth = THREE.MathUtils.smoothstep;
        swing = (-0.55 * smooth(t, 0, 0.17) + 1.55 * smooth(t, 0.17, 0.32)
          + 0.86 * smooth(t, 0.32, 0.5) - 1.86 * smooth(t, 0.53, 0.95)) * this.motionScale;
      }
      this._ballPosition(t, ball.position);
      ball.rotation.set(t * 16, 0, t * 10);
      if (this.motionScale) {
        for (let i = 0; i < 20 && t > i * 0.004; i++) {
          this._ballPosition(t - i * 0.004, this.dummy.position);
          this.dummy.scale.setScalar(0.19 * (1 - i / 20));
          this.dummy.updateMatrix();
          this.trail.setMatrixAt(i, this.dummy.matrix);
          this.trail.count++;
        }
        this.trail.instanceMatrix.needsUpdate = true;
      }
      if (!f.hitDone && t >= contact) {
        f.hitDone = true;
        if (out && this.motionScale) this._scatterStumps();
        const big = out || f.kind === 'six' || f.kind === 'four';
        this.cameraShake = big ? 0.17 : 0.045;
        this.flashLight.color.copy(this.trail.material.color);
        this.flashLight.intensity = this.motionScale * (big ? 48 : 12);
        this._spawnBurst({
          origin: this._ballPosition(contact, new THREE.Vector3()),
          count: big ? 44 : 10,
          colors: [this.trail.material.color.getHex(), 0xffffff, 0xffbd42],
          speed: big ? 6.8 : 3.6,
        });
      }
      if (t >= f.duration) f.active = false;
    }
    this.batPivot.rotation.set(0.25 - 0.64 * swing + Math.sin(elapsed * 1.8) * 0.03 * (1 - swing),
      0.3 * (1 - swing), -0.35 + 1.1 * swing);
    if (ball.visible) {
      this.ballShadow.position.set(ball.position.x, 0.012, ball.position.z);
      this.ballShadow.material.opacity = 0.7 / (1 + ball.position.y);
      this.ballShadow.scale.setScalar(0.75 + ball.position.y * 0.25);
    }
  }

  _updateStumps(dt) {
    if (!this.stumpPhysics.scattered) return;
    for (const p of this.stumpPhysics.pieces) {
      p.vel.y -= 18 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.angVel.x * dt;
      p.mesh.rotation.y += p.angVel.y * dt;
      p.mesh.rotation.z += p.angVel.z * dt;
      if (p.mesh.position.y < 0.08) {
        p.mesh.position.y = 0.08;
        p.vel.y = Math.abs(p.vel.y) * 0.35;
        p.vel.x *= 0.7;
        p.vel.z *= 0.7;
        p.angVel.multiplyScalar(0.65);
      }
    }

    this.stumpPhysics.resetTimer -= dt;
    if (this.stumpPhysics.resetTimer <= 0) {
      this._resetStumpsImmediate();
    }
  }

  _updateParticles(dt) {
    let anyUpdated = false;
    this.particles.forEach((p, idx) => {
      if (!p.active) return;
      anyUpdated = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.particleInstanced.setMatrixAt(idx, this.zeroMat);
        return;
      }
      p.vel.y -= 9.5 * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.rot.x += dt * 7;
      p.rot.y += dt * 9;
      const scale = (1 - p.life / p.maxLife) * 1.1;
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.copy(p.rot);
      this.dummy.scale.set(scale, scale * 1.75, scale);
      this.dummy.updateMatrix();
      this.particleInstanced.setMatrixAt(idx, this.dummy.matrix);
      this.particleInstanced.setColorAt(idx, p.color);
    });
    if (anyUpdated) {
      this.particleInstanced.instanceMatrix.needsUpdate = true;
      if (this.particleInstanced.instanceColor) this.particleInstanced.instanceColor.needsUpdate = true;
    }
  }

  _updateCamera(dt, elapsed) {
    this.pointerOffset.x = damp(this.pointerOffset.x, this.pointerTarget.x, 8, dt);
    this.pointerOffset.y = damp(this.pointerOffset.y, this.pointerTarget.y, 8, dt);

    const targetPos = this.targetPos;
    const targetLook = this.targetLook;

    if (this.sceneMode === 'HOME' || this.sceneMode === 'LOBBY') {
      const ang = elapsed * 0.14 * this.motionScale + this.pointerOffset.x * 1.4;
      const radius = 15.5;
      targetPos.set(Math.sin(ang) * radius, 6.8 + this.pointerOffset.y * 2.5, Math.cos(ang) * radius);
      targetLook.set(0, 1.3, 0);
    } else {
      const flight = this.ballFlight;
      const push = flight.active ? Math.sin(Math.PI * flight.elapsed / flight.duration) : 0;
      const drift = Math.sin(elapsed * 0.65) * (this.sceneMode === 'VICTORY' ? 0.9 : 0.2);
      targetPos.set(this.pointerOffset.x * 2 + drift * this.motionScale,
        2.7 - this.pointerOffset.y, 7.6 - push * 0.35 * this.motionScale);
      targetLook.set(0, 1.58 + push * 0.16 * this.motionScale, 0.2);
    }

    this.camPosCurrent.lerp(targetPos, this.motionScale ? 1 - Math.exp(-5.5 * dt) : 1);
    this.camLookCurrent.lerp(targetLook, this.motionScale ? 1 - Math.exp(-6.5 * dt) : 1);

    if (this.cameraShake > 0) {
      this.cameraShake *= Math.exp(-16 * dt);
    }
    this.cameraShake *= this.motionScale;
    const shakeX = (Math.random() - 0.5) * this.cameraShake;
    const shakeY = (Math.random() - 0.5) * this.cameraShake;

    this.camera.position.set(
      this.camPosCurrent.x + shakeX,
      this.camPosCurrent.y + shakeY,
      this.camPosCurrent.z,
    );
    this.camera.lookAt(this.camLookCurrent);
  }

  _tick() {
    this.timer.update();
    const dt = Math.min(0.25, this.timer.getDelta());
    const elapsed = this.timer.getElapsed() * this.motionScale;

    // Shimmer crowd lights gently
    this.crowdInstanced.count = this.motionScale === 1 ? this.crowdBase.length : 0;
    if (this.crowdInstanced.count) {
      for (let i = 0; i < this.crowdBase.length; i += 1) {
        const b = this.crowdBase[i];
        const pulse = 0.1 + 0.72 * Math.pow(Math.max(0, Math.sin(elapsed * 2.8 + b.phase)), 32);
        this.dummy.position.set(b.x, b.y, b.z);
        this.dummy.rotation.set(0, b.angle + Math.PI, 0);
        this.dummy.scale.setScalar(pulse);
        this.dummy.updateMatrix();
        this.crowdInstanced.setMatrixAt(i, this.dummy.matrix);
      }
      this.crowdInstanced.instanceMatrix.needsUpdate = true;
    }

    if (this.flashLight.intensity > 0) {
      this.flashLight.intensity = damp(this.flashLight.intensity, 0, 5.5, dt);
    }

    if (this.sceneMode === 'VICTORY' && Math.random() < dt * 2.2 * this.motionScale) {
      this._spawnBurst({
        origin: new THREE.Vector3((Math.random() - 0.5) * 4, 2.2, (Math.random() - 0.5) * 2),
        count: 18,
        colors: [0xf5b82e, 0x22c55e, 0x38bdf8, 0xffffff],
        speed: 7.5,
      });
    }

    this.leftHand.update(dt, elapsed, this.motionScale);
    this.rightHand.update(dt, elapsed, this.motionScale);
    this._updateCoin(dt, elapsed);
    this._updateBallAndBat(dt, elapsed);
    const steps = Math.max(1, Math.ceil(dt * 60));
    for (let i = 0; i < steps; i++) {
      this._updateStumps(dt / steps);
      this._updateParticles(dt / steps);
    }
    this._updateCamera(dt, elapsed);

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (!this.supported) return;
    if (this.resizeObserver) this.resizeObserver.disconnect();
    this.renderer.setAnimationLoop(null);
    this.timer.dispose();
    this.leftHand.dispose();
    this.rightHand.dispose();
    this.scene.traverse((obj) => {
      if (obj.isInstancedMesh) obj.dispose();
      if (obj.isMesh || obj.isSprite) {
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => {
          if (!m) return;
          for (const val of Object.values(m)) {
            if (val?.isTexture) val.dispose();
          }
          m.dispose();
        });
      }
    });
    this.renderer.dispose();
  }
}
