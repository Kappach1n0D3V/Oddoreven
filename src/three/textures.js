import * as THREE from 'three';

export function createPitchTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  // Mowed stadium outfield rings + radial darkening
  ctx.fillStyle = '#14492b';
  ctx.fillRect(0, 0, 1024, 1024);

  const stripeCount = 16;
  const stripeW = 1024 / stripeCount;
  for (let i = 0; i < stripeCount; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(34, 139, 76, 0.28)' : 'rgba(9, 44, 24, 0.28)';
    ctx.fillRect(i * stripeW, 0, stripeW, 1024);
  }

  // Subtle mowed concentric inner ring
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 4;
  ctx.setLineDash([16, 12]);
  ctx.beginPath();
  ctx.arc(512, 512, 340, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Center 22-yard cricket pitch strip
  const pitchX = 432;
  const pitchY = 230;
  const pitchW = 160;
  const pitchH = 564;

  const pitchGrad = ctx.createLinearGradient(pitchX, pitchY, pitchX + pitchW, pitchY);
  pitchGrad.addColorStop(0, '#a8875a');
  pitchGrad.addColorStop(0.5, '#c7a777');
  pitchGrad.addColorStop(1, '#a8875a');
  ctx.fillStyle = pitchGrad;
  ctx.fillRect(pitchX, pitchY, pitchW, pitchH);

  // Pitch wear / footmarks near creases
  ctx.fillStyle = 'rgba(110, 82, 46, 0.25)';
  ctx.beginPath();
  ctx.ellipse(512, 310, 42, 24, 0, 0, Math.PI * 2);
  ctx.ellipse(512, 714, 42, 24, 0, 0, Math.PI * 2);
  ctx.fill();

  // Crisp white crease lines
  ctx.strokeStyle = 'rgba(250, 248, 240, 0.92)';
  ctx.lineWidth = 4;
  // Popping creases & bowling creases at both ends
  for (const baseY of [285, 739]) {
    const dir = baseY < 512 ? 1 : -1;
    // Bowling crease
    ctx.beginPath();
    ctx.moveTo(pitchX + 18, baseY);
    ctx.lineTo(pitchX + pitchW - 18, baseY);
    ctx.stroke();

    // Popping crease
    ctx.beginPath();
    ctx.moveTo(pitchX - 18, baseY + dir * 32);
    ctx.lineTo(pitchX + pitchW + 18, baseY + dir * 32);
    ctx.stroke();

    // Return creases
    ctx.beginPath();
    ctx.moveTo(pitchX + 20, baseY - dir * 18);
    ctx.lineTo(pitchX + 20, baseY + dir * 32);
    ctx.moveTo(pitchX + pitchW - 20, baseY - dir * 18);
    ctx.lineTo(pitchX + pitchW - 20, baseY + dir * 32);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createCoinFaceTexture({
  label = 'ODD',
  sub = '1 · 3 · 5 · 7 · 9 · 11',
  primary = '#ffd35c',
  secondary = '#b87614',
  ink = '#231503',
}) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Metallic radial sheen
  const grad = ctx.createRadialGradient(210, 190, 30, 256, 256, 256);
  grad.addColorStop(0, '#fff4bd');
  grad.addColorStop(0.45, primary);
  grad.addColorStop(1, secondary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Embossed notched outer rim
  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.arc(256, 256, 232, 0, Math.PI * 2);
  ctx.stroke();

  ctx.setLineDash([10, 12]);
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(256, 256, 206, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  // Inner crest circle
  ctx.fillStyle = 'rgba(25, 16, 4, 0.14)';
  ctx.beginPath();
  ctx.arc(256, 256, 168, 0, Math.PI * 2);
  ctx.fill();

  // Main label
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 108px "Outfit", system-ui, sans-serif';
  ctx.fillText(label, 256, 234);

  // Subtitle
  ctx.font = '800 30px "JetBrains Mono", monospace';
  ctx.fillText(sub, 256, 326);

  // Small crown / cricket star above
  ctx.font = '700 34px system-ui, sans-serif';
  ctx.fillText('★ HAND CRICKET ★', 256, 138);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createCricketBallTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Deep cherry leather
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#991b1b');
  grad.addColorStop(0.5, '#dc2626');
  grad.addColorStop(1, '#7f1d1d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Equatorial stitched seam
  ctx.fillStyle = '#f8fafc';
  for (let x = 8; x < 512; x += 20) {
    ctx.fillRect(x, 114, 11, 5);
    ctx.fillRect(x + 4, 137, 11, 5);
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 128);
  ctx.lineTo(512, 128);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSoftGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.45)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
