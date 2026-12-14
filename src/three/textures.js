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
  ctx.lineWidth = 2;
  ctx.setLineDash([16, 12]);
  ctx.beginPath();
  ctx.arc(512, 512, 340, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Center 22-yard cricket pitch strip
  const pitchX = 460;
  const pitchY = 430;
  const pitchW = 104;
  const pitchH = 364;

  const pitchGrad = ctx.createLinearGradient(pitchX, pitchY, pitchX + pitchW, pitchY);
  pitchGrad.addColorStop(0, '#a8875a');
  pitchGrad.addColorStop(0.5, '#c7a777');
  pitchGrad.addColorStop(1, '#a8875a');
  ctx.fillStyle = pitchGrad;
  ctx.fillRect(pitchX, pitchY, pitchW, pitchH);

  // Pitch wear / footmarks near creases
  ctx.fillStyle = 'rgba(110, 82, 46, 0.25)';
  ctx.beginPath();
  ctx.ellipse(512, 493, 42, 24, 0, 0, Math.PI * 2);
  ctx.ellipse(512, 714, 42, 24, 0, 0, Math.PI * 2);
  ctx.fill();

  const turf = ctx.getImageData(0, 0, 1024, 1024);
  for (let i = 0; i < turf.data.length; i += 4) {
    const grain = (Math.random() - 0.5) * 38;
    for (let c = 0; c < 3; c++) turf.data[i + c] += grain;
  }
  ctx.putImageData(turf, 0, 0);

  // Crisp white crease lines
  ctx.strokeStyle = 'rgba(250, 248, 240, 0.92)';
  ctx.lineWidth = 2;
  // Popping creases & bowling creases at both ends
  for (const baseY of [477, 739]) {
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

export function createStandTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#081326';
  ctx.fillRect(0, 0, 2048, 320);
  const jerseys = ['#2984aa', '#f6ad50', '#3f507e', '#87bddd', '#3aadb8', '#f16c59'];
  for (const top of [32, 166]) {
    for (let row = 0; row < 9; row++) {
      const y = top + row * 11;
      ctx.fillStyle = '#203455';
      ctx.fillRect(0, y, 2048, 2);
      for (let x = 0; x < 2048; x += 8) {
        if (x % 256 < 16 || Math.random() < 0.12) continue;
        const h = y + Math.random() * 4;
        ctx.globalAlpha = 0.25 + Math.random() * 0.7;
        ctx.fillStyle = '#e2b092';
        ctx.fillRect(x + 1, h, 4, 4);
        ctx.fillStyle = jerseys[Math.floor(Math.random() * jerseys.length)];
        ctx.fillRect(x, h + 4, 6, 6);
      }
      ctx.globalAlpha = 1;
    }
  }
  for (let x = 0; x < 2048; x += 128) {
    ctx.fillStyle = '#243e5c';
    ctx.fillRect(x, 0, 122, 16);
    ctx.fillStyle = '#b9ecff';
    ctx.fillRect(x + 8, 16, 106, 4);
    ctx.fillStyle = '#387a96';
    ctx.fillRect(x, 21, 128, 3);
    const color = x % 512 < 256 ? '#35e4ce' : '#ffb638';
    ctx.fillStyle = color;
    ctx.fillRect(x, 140, 124, 6);
    ctx.fillRect(x, 273, 128, 3);
    for (let j = 0; j < 4; j++) {
      ctx.fillRect(x + j * 7, 286, 4, 19);
    }
    ctx.fillStyle = '#f4fbff';
    ctx.font = 'italic 900 19px Arial';
    ctx.fillText('ODD / EVEN', x + 30, 302, 93);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.repeat.x = 5;
  return map;
}
