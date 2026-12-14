import * as THREE from 'three';
import {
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
    this.camPosCurrent = new THREE.Vector3(0, 7.5, 14.5);
    this.camLookCurrent = new THREE.Vector3(0, 1.4, 0);

    // Sub-animation states
    this.coinState = {
      visible: false,
      flipping: false,
      elapsed: 0,
      duration: 1.35,
      startRotX: 0,
      targetRotX: 0,
      baseY: 1.9,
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

    this.batSwing = {
      active: false,
      elapsed: 0,
      duration: 0.45,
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
    this.scene.background = new THREE.Color(0x06110c);
    this.scene.fog = new THREE.FogExp2(0x06110c, 0.017);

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
    const hemi = new THREE.HemisphereLight(0xa7f3d0, 0x0b1f15, 0.9);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5dc, 2.6);
    keyLight.position.set(8, 16, 10);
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

    const rimLeft = new THREE.PointLight(0xf5b82e, 45, 25, 2);
    rimLeft.position.set(-5, 4.5, 3);
    this.scene.add(rimLeft);

    const rimRight = new THREE.PointLight(0x38bdf8, 45, 25, 2);
    rimRight.position.set(5, 4.5, 3);
    this.scene.add(rimRight);

    this.flashLight = new THREE.PointLight(0x22c55e, 0, 22, 2);
    this.flashLight.position.set(0, 3.8, 1.5);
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
      new THREE.TorusGeometry(20.5, 0.18, 10, 80),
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

    // Stadium tiered stands bowl
    const bowlMat = new THREE.MeshStandardMaterial({
      color: 0x0d1c16,
      roughness: 0.9,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    const stands = new THREE.Mesh(new THREE.CylinderGeometry(32, 23, 8.5, 48, 1, true), bowlMat);
    stands.position.y = 4.0;
    this.scene.add(stands);

    // Instanced glowing stadium crowd camera flashes / fans around stands
    const fanCount = 240;
    this.crowdInstanced = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.16, 6, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      fanCount,
    );
    this.crowdBase = [];
    const color = new THREE.Color();
    for (let i = 0; i < fanCount; i += 1) {
      const angle = (i / fanCount) * Math.PI * 2 + (i % 3) * 0.17;
      const tier = i % 4;
      const r = 24.2 + tier * 1.85;
      const y = 1.1 + tier * 1.55 + Math.random() * 0.4;
      this.crowdBase.push({ angle, r, y, phase: Math.random() * Math.PI * 2 });
      this.dummy.position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
      this.dummy.scale.setScalar(0.8);
      this.dummy.updateMatrix();
      this.crowdInstanced.setMatrixAt(i, this.dummy.matrix);

      const palette = [0xf5b82e, 0x22c55e, 0x38bdf8, 0xf8fafc];
      color.setHex(palette[i % palette.length]);
      this.crowdInstanced.setColorAt(i, color);
    }
    this.crowdInstanced.instanceMatrix.needsUpdate = true;
    if (this.crowdInstanced.instanceColor) this.crowdInstanced.instanceColor.needsUpdate = true;
    this.scene.add(this.crowdInstanced);

    // 4 Stadium Floodlight Towers
    const glowTex = createSoftGlowTexture();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.35 });
    const headMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
    const towerAngles = [Math.PI * 0.22, Math.PI * 0.78, Math.PI * 1.22, Math.PI * 1.78];

    towerAngles.forEach((ang) => {
      const tower = new THREE.Group();
      const tx = Math.cos(ang) * 28;
      const tz = Math.sin(ang) * 28;
      tower.position.set(tx, 0, tz);
      tower.lookAt(0, 8, 0);

      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.48, 17, 10), poleMat);
      mast.position.y = 8.5;
      tower.add(mast);

      const bank = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.5, 0.35), headMat);
      bank.position.y = 17.2;
      tower.add(bank);

      const halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTex,
          color: 0xfff2c2,
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      halo.position.y = 17.2;
      halo.scale.set(11, 11, 1);
      tower.add(halo);

      this.scene.add(tower);
    });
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
    const gripMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.7 });

    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.28, 0.11), willowMat);
    blade.position.y = -0.82;
    blade.castShadow = true;
    this.batPivot.add(blade);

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
      metalness: 0.55,
      roughness: 0.26,
    });
    const botMat = new THREE.MeshStandardMaterial({
      map: evenTex,
      metalness: 0.55,
      roughness: 0.26,
    });

    this.coinGroup = new THREE.Group();
    this.coinGroup.position.set(0, 1.9, 0.35);

    // Cylinder materials order: [side, top (+Y = ODD), bottom (-Y = EVEN)]
    this.coinMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.86, 0.86, 0.12, 48),
      [sideMat, topMat, botMat],
    );
    this.coinMesh.castShadow = true;
    this.coinGroup.add(this.coinMesh);

    const edgeRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.86, 0.055, 12, 48),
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
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      poolSize,
    );
    this.particleInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < poolSize; i += 1) {
      this.particleInstanced.setMatrixAt(i, zeroMat);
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
    this.scene.add(this.particleInstanced);
  }

  _spawnBurst({ origin, count = 36, colors = [0xf5b82e, 0x22c55e, 0xffffff], speed = 7.5 }) {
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
    // Widen FOV gently on narrow portrait screens so both hands stay framed cleanly
    this.camera.fov = width < 520 ? 54 : 44;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  setMotionEnabled(enabled) {
    this.motionScale = enabled ? 1 : 0.2;
  }

  /**
   * Syncs 3D scene visuals with the current game screen & match state.
   */
  syncFromViewModel(vm) {
    if (!this.supported) return;

    if (vm.screen !== 'MATCH' || !vm.match) {
      this.sceneMode = vm.screen === 'ROOM_LOBBY' ? 'LOBBY' : 'HOME';
      this.coinState.visible = false;
      this.coinGroup.visible = false;
      this.leftHand.group.visible = false;
      this.rightHand.group.visible = false;
      this.batPivot.visible = true;
      this._resetStumpsImmediate();
      return;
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
      this.coinState.visible = true;
      this.coinGroup.visible = true;
    } else {
      this.coinState.visible = false;
      this.coinGroup.visible = false;
    }

    // Bat visible during innings
    this.batPivot.visible = !isTossFlow;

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
    // Land facing slightly tilted toward camera: ODD = +Y face up (0.55 rad), EVEN = -Y face up (PI + 0.55 rad)
    const landTilt = parity === 'ODD' ? 0.55 : Math.PI + 0.55;
    const baseTurns = Math.ceil(this.coinState.startRotX / (Math.PI * 2)) * (Math.PI * 2);
    this.coinState.targetRotX = baseTurns + Math.PI * 6 + landTilt;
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

    if (isOut) {
      this.ballFlight.kind = 'out';
      this.ballFlight.duration = 0.85;
    } else if (runsScored >= 6) {
      this.ballFlight.kind = 'six';
      this.ballFlight.duration = 1.25;
      this.batSwing.active = true;
      this.batSwing.elapsed = 0;
    } else if (runsScored >= 4) {
      this.ballFlight.kind = 'four';
      this.ballFlight.duration = 1.05;
      this.batSwing.active = true;
      this.batSwing.elapsed = 0;
    } else {
      this.ballFlight.kind = 'runs';
      this.ballFlight.duration = 0.85;
      this.batSwing.active = true;
      this.batSwing.elapsed = 0;
    }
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
      this.coinState.elapsed += dt;
      const t = Math.min(1, this.coinState.elapsed / this.coinState.duration);
      // Smooth ease-out rotation + parabolic vertical launch
      const eased = 1 - Math.pow(1 - t, 3);
      this.coinMesh.rotation.x = THREE.MathUtils.lerp(
        this.coinState.startRotX,
        this.coinState.targetRotX,
        eased,
      );
      this.coinMesh.rotation.z = Math.sin(t * Math.PI * 2) * 0.25;
      this.coinGroup.position.y = 1.85 + Math.sin(t * Math.PI) * 3.1;
      if (t >= 1) {
        this.coinState.flipping = false;
        this.flashLight.color.setHex(this.coinState.winnerParity === 'ODD' ? 0xf5b82e : 0x38bdf8);
        this.flashLight.intensity = 70;
        this._spawnBurst({
          origin: new THREE.Vector3(0, 2.0, 0.35),
          count: 34,
          colors: this.coinState.winnerParity === 'ODD' ? [0xf5b82e, 0xffffff] : [0x38bdf8, 0xffffff],
          speed: 6.8,
        });
      }
    } else {
      this.coinGroup.position.y = 1.85 + Math.sin(elapsed * 2.6) * 0.14 * this.motionScale;
      this.coinMesh.rotation.y += dt * 1.15 * this.motionScale;
      this.coinMesh.rotation.z = damp(this.coinMesh.rotation.z, 0, 8, dt);
    }
  }

  _updateBallAndBat(dt, elapsed) {
    // Bat swing animation
    if (this.batSwing.active) {
      this.batSwing.elapsed += dt;
      const p = Math.min(1, this.batSwing.elapsed / this.batSwing.duration);
      const swingAngle = Math.sin(p * Math.PI) * 1.65;
      this.batPivot.rotation.set(0.25 - swingAngle, 0.3 + swingAngle * 0.4, -0.35);
      if (p >= 1) this.batSwing.active = false;
    } else {
      this.batPivot.rotation.x = damp(this.batPivot.rotation.x, 0.25 + Math.sin(elapsed * 1.8) * 0.05, 8, dt);
      this.batPivot.rotation.y = damp(this.batPivot.rotation.y, 0.3, 8, dt);
    }

    // Ball flight
    if (!this.ballFlight.active) {
      if (this.sceneMode === 'HOME' || this.sceneMode === 'LOBBY') {
        const orbitAng = elapsed * 0.75 * this.motionScale;
        this.cricketBall.position.set(
          Math.cos(orbitAng) * 2.2,
          1.25 + Math.sin(elapsed * 2.2) * 0.28,
          Math.sin(orbitAng) * 2.2,
        );
        this.cricketBall.rotation.x += dt * 3.5;
        this.cricketBall.rotation.y += dt * 2.2;
      } else {
        this.cricketBall.position.set(0, 0.23, 2.2);
        this.cricketBall.rotation.y += dt * 1.2 * this.motionScale;
      }
      return;
    }

    this.ballFlight.elapsed += dt;
    const t = Math.min(1, this.ballFlight.elapsed / this.ballFlight.duration);
    this.cricketBall.rotation.x += dt * 16;
    this.cricketBall.rotation.z += dt * 10;

    if (this.ballFlight.kind === 'out') {
      // Delivery straight from far crease -> smashes stumps at t=0.45
      if (t < 0.45) {
        const u = t / 0.45;
        this.cricketBall.position.set(0, 0.3 + Math.sin(u * Math.PI) * 0.85, THREE.MathUtils.lerp(4.2, -1.6, u));
      } else {
        if (!this.ballFlight.hitDone) {
          this.ballFlight.hitDone = true;
          this.cameraShake = 0.45;
          this.flashLight.color.setHex(0xef4444);
          this.flashLight.intensity = 95;
          this._scatterStumps();
          this._spawnBurst({
            origin: new THREE.Vector3(0, 1.1, -1.65),
            count: 40,
            colors: [0xef4444, 0xf5b82e, 0xffffff],
            speed: 8.5,
          });
        }
        const u = (t - 0.45) / 0.55;
        this.cricketBall.position.set(u * 1.4, 0.85 * (1 - u) + 0.22, -1.6 - u * 3.8);
      }
    } else {
      // Delivery -> bat strike at t=0.28 -> towering arc / boundary drive
      if (t < 0.28) {
        const u = t / 0.28;
        this.cricketBall.position.set(0, 0.35 + Math.sin(u * Math.PI) * 0.7, THREE.MathUtils.lerp(3.8, -0.6, u));
      } else {
        if (!this.ballFlight.hitDone) {
          this.ballFlight.hitDone = true;
          const isSix = this.ballFlight.kind === 'six';
          const isFour = this.ballFlight.kind === 'four';
          this.cameraShake = isSix ? 0.35 : isFour ? 0.2 : 0.08;
          if (isSix || isFour) {
            this.flashLight.color.setHex(isSix ? 0xf5b82e : 0x22c55e);
            this.flashLight.intensity = isSix ? 105 : 70;
            this._spawnBurst({
              origin: new THREE.Vector3(0, 1.3, -0.6),
              count: isSix ? 55 : 28,
              colors: isSix ? [0xf5b82e, 0xffd35c, 0xffffff] : [0x22c55e, 0x86efac, 0xffffff],
              speed: isSix ? 10 : 7,
            });
          }
        }
        const u = (t - 0.28) / 0.72;
        const height = this.ballFlight.kind === 'six' ? 7.8 : this.ballFlight.kind === 'four' ? 1.8 : 1.3;
        const dist = this.ballFlight.kind === 'six' ? 16 : this.ballFlight.kind === 'four' ? 12 : 6;
        const side = (this.ballFlight.runs % 2 === 0 ? 1 : -1) * u * 3.2;
        this.cricketBall.position.set(
          side,
          0.4 + Math.sin(u * Math.PI) * height,
          -0.6 + u * dist,
        );
      }
    }

    if (t >= 1) {
      this.ballFlight.active = false;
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
    const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
    let anyUpdated = false;
    this.particles.forEach((p, idx) => {
      if (!p.active) return;
      anyUpdated = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.particleInstanced.setMatrixAt(idx, zeroMat);
        return;
      }
      p.vel.y -= 9.5 * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.rot.x += dt * 7;
      p.rot.y += dt * 9;
      const scale = (1 - p.life / p.maxLife) * 1.1;
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.copy(p.rot);
      this.dummy.scale.setScalar(scale);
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

    const targetPos = new THREE.Vector3();
    const targetLook = new THREE.Vector3();

    if (this.sceneMode === 'HOME' || this.sceneMode === 'LOBBY') {
      const ang = elapsed * 0.14 * this.motionScale + this.pointerOffset.x * 1.4;
      const radius = 15.5;
      targetPos.set(Math.sin(ang) * radius, 6.8 + this.pointerOffset.y * 2.5, Math.cos(ang) * radius);
      targetLook.set(0, 1.3, 0);
    } else if (this.sceneMode === 'TOSS') {
      targetPos.set(this.pointerOffset.x * 3.0, 3.0 - this.pointerOffset.y * 1.2, 7.6);
      targetLook.set(0, 1.65, 0.2);
    } else if (this.sceneMode === 'VICTORY') {
      const ang = Math.sin(elapsed * 0.55 * this.motionScale) * 1.4 + this.pointerOffset.x * 2.0;
      targetPos.set(Math.sin(ang) * 7.8, 3.3 - this.pointerOffset.y * 1.2, Math.cos(ang) * 7.8);
      targetLook.set(0, 1.4, 0.2);
    } else {
      targetPos.set(this.pointerOffset.x * 2.8, 2.95 - this.pointerOffset.y * 1.1, 7.45);
      targetLook.set(0, 1.35, 0.0);
    }

    this.camPosCurrent.lerp(targetPos, 1 - Math.exp(-5.5 * dt));
    this.camLookCurrent.lerp(targetLook, 1 - Math.exp(-6.5 * dt));

    if (this.cameraShake > 0) {
      this.cameraShake = Math.max(0, this.cameraShake - dt * 1.8);
    }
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
    const dt = Math.min(0.05, this.timer.getDelta());
    const elapsed = this.timer.getElapsed();

    // Shimmer crowd lights gently
    if (this.crowdInstanced && this.motionScale > 0.3) {
      for (let i = 0; i < this.crowdBase.length; i += 1) {
        const b = this.crowdBase[i];
        const pulse = 0.65 + 0.45 * Math.sin(elapsed * 2.8 + b.phase);
        this.dummy.position.set(Math.cos(b.angle) * b.r, b.y, Math.sin(b.angle) * b.r);
        this.dummy.rotation.set(0, 0, 0);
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

    this.leftHand.update(dt, elapsed);
    this.rightHand.update(dt, elapsed);
    this._updateCoin(dt, elapsed);
    this._updateBallAndBat(dt, elapsed);
    this._updateStumps(dt);
    this._updateParticles(dt);
    this._updateCamera(dt, elapsed);

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (!this.supported) return;
    if (this.resizeObserver) this.resizeObserver.disconnect();
    this.renderer.setAnimationLoop(null);
    this.leftHand.dispose();
    this.rightHand.dispose();
    this.scene.traverse((obj) => {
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
