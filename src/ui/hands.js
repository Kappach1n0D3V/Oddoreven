// Bespoke illustrated SVG hand gestures matching Instructables Hand Cricket (1 to 6 + closed fist)

const PALM_FILL = '#f8cfa6';
const PALM_SHADE = '#e6b282';
const STROKE = '#231811';

function wrapSvg(inner, { mirrored = false, className = '', size = 72, label = '' } = {}) {
  const transform = mirrored ? 'transform="translate(120, 0) scale(-1, 1)"' : '';
  const aria = label ? `aria-label="${label}" role="img"` : 'aria-hidden="true"';
  return `<svg class="hand-svg ${className}" width="${size}" height="${size}" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" ${aria}>
    <g ${transform}>${inner}</g>
  </svg>`;
}

function wristAndPalmBase() {
  return `
    <!-- Wrist cuff -->
    <path d="M36 96 L38 114 C38 116 40 118 44 118 L76 118 C80 118 82 116 82 114 L84 96 Z" fill="#1e293b" stroke="${STROKE}" stroke-width="3" stroke-linejoin="round"/>
    <line x1="42" y1="103" x2="78" y2="103" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round"/>
    <!-- Palm -->
    <path d="M32 62 C30 82 35 98 44 100 L76 100 C86 98 90 80 88 60 L85 52 C85 48 35 48 34 52 Z" fill="${PALM_FILL}" stroke="${STROKE}" stroke-width="3.2" stroke-linejoin="round"/>
    <path d="M40 76 C50 72 68 74 78 82" stroke="${PALM_SHADE}" stroke-width="2.4" stroke-linecap="round"/>
  `;
}

function fingerExtended(x, yTop, width = 12, height = 42, tilt = 0) {
  const r = width / 2;
  const xCenter = x + r;
  return `
    <g transform="rotate(${tilt}, ${xCenter}, ${yTop + height})">
      <rect x="${x}" y="${yTop}" width="${width}" height="${height}" rx="${r}" fill="${PALM_FILL}" stroke="${STROKE}" stroke-width="3" />
      <path d="M${x + 3} ${yTop + 6} Q${xCenter} ${yTop + 9} ${x + width - 3} ${yTop + 6}" stroke="${PALM_SHADE}" stroke-width="1.8" stroke-linecap="round" />
      <line x1="${x + 3}" y1="${yTop + height * 0.45}" x2="${x + width - 3}" y2="${yTop + height * 0.45}" stroke="${PALM_SHADE}" stroke-width="1.8" stroke-linecap="round" />
    </g>
  `;
}

function fingerCurled(x, y = 52, width = 13) {
  return `
    <rect x="${x}" y="${y}" width="${width}" height="20" rx="6.5" fill="${PALM_SHADE}" stroke="${STROKE}" stroke-width="3" />
    <line x1="${x + 3}" y1="${y + 10}" x2="${x + width - 3}" y2="${y + 10}" stroke="${STROKE}" stroke-width="1.8" stroke-opacity="0.35" stroke-linecap="round" />
  `;
}

function thumbTuckedAcross() {
  return `
    <path d="M26 66 C25 56 36 52 54 57 C62 59 64 68 56 71 C45 73 35 72 28 70 Z" fill="${PALM_FILL}" stroke="${STROKE}" stroke-width="3" stroke-linejoin="round" />
  `;
}

export function renderHandSvg(gestureKey, opts = {}) {
  switch (Number(gestureKey) || gestureKey) {
    case 1: {
      // Index finger extended
      const inner = `
        ${wristAndPalmBase()}
        ${fingerExtended(34, 14, 13, 44, -4)}
        ${fingerCurled(48, 52, 13)}
        ${fingerCurled(61, 53, 13)}
        ${fingerCurled(74, 56, 12)}
        ${thumbTuckedAcross()}
      `;
      return wrapSvg(inner, { ...opts, label: opts.label || 'Hand gesture 1: Index finger' });
    }

    case 2: {
      // Index and middle fingers extended (scissors / peace sign)
      const inner = `
        ${wristAndPalmBase()}
        ${fingerExtended(34, 15, 13, 43, -10)}
        ${fingerExtended(49, 13, 13, 45, 7)}
        ${fingerCurled(62, 54, 13)}
        ${fingerCurled(75, 57, 12)}
        ${thumbTuckedAcross()}
      `;
      return wrapSvg(inner, { ...opts, label: opts.label || 'Hand gesture 2: Two fingers' });
    }

    case 3: {
      // Instructables Step 3: Middle, ring, and little fingers extended; index & thumb meet
      const inner = `
        ${wristAndPalmBase()}
        ${fingerExtended(48, 13, 13, 45, -3)}
        ${fingerExtended(62, 16, 13, 42, 3)}
        ${fingerExtended(75, 24, 11.5, 36, 9)}
        ${fingerCurled(34, 54, 13)}
        <path d="M25 68 C24 57 35 53 47 59 C52 62 51 69 44 71 C36 72 28 71 25 68 Z" fill="${PALM_FILL}" stroke="${STROKE}" stroke-width="3" stroke-linejoin="round" />
      `;
      return wrapSvg(inner, { ...opts, label: opts.label || 'Hand gesture 3: Three fingers' });
    }

    case 4: {
      // Four fingers extended (excluding thumb)
      const inner = `
        ${wristAndPalmBase()}
        ${fingerExtended(33, 19, 12.5, 40, -6)}
        ${fingerExtended(47, 13, 12.5, 45, -1)}
        ${fingerExtended(61, 16, 12.5, 42, 3)}
        ${fingerExtended(75, 24, 11.5, 36, 8)}
        ${thumbTuckedAcross()}
      `;
      return wrapSvg(inner, { ...opts, label: opts.label || 'Hand gesture 4: Four fingers' });
    }

    case 5: {
      // Open palm: all 5 digits extended
      const inner = `
        ${wristAndPalmBase()}
        ${fingerExtended(34, 19, 12.5, 40, -7)}
        ${fingerExtended(48, 13, 12.5, 45, -1)}
        ${fingerExtended(62, 16, 12.5, 42, 4)}
        ${fingerExtended(76, 24, 11.5, 36, 10)}
        <!-- Extended Thumb -->
        <path d="M35 84 L16 64 C12 60 14 52 21 53 C25 54 31 61 38 69 Z" fill="${PALM_FILL}" stroke="${STROKE}" stroke-width="3" stroke-linejoin="round" />
      `;
      return wrapSvg(inner, { ...opts, label: opts.label || 'Hand gesture 5: Open palm' });
    }

    case 6: {
      // Instructables Step 3: Clenched fist with thumb extended (thumbs up)
      const inner = `
        <!-- Wrist -->
        <path d="M24 62 L10 64 C8 64 7 66 7 69 L7 92 C7 95 8 97 10 97 L25 99 Z" fill="#1e293b" stroke="${STROKE}" stroke-width="3" stroke-linejoin="round"/>
        <line x1="18" y1="67" x2="18" y2="94" stroke="#f59e0b" stroke-width="2.5" stroke-linecap="round"/>
        <!-- Sideways fist body -->
        <path d="M24 60 C24 52 33 48 44 48 L74 48 C83 48 88 53 88 60 L88 92 C88 98 81 102 72 102 L34 102 C27 102 24 96 24 89 Z" fill="${PALM_FILL}" stroke="${STROKE}" stroke-width="3.2" stroke-linejoin="round"/>
        <!-- Extended Thumb straight up -->
        <path d="M40 50 L42 18 C43 11 55 11 56 18 L57 42 C57 47 54 50 49 50 Z" fill="${PALM_FILL}" stroke="${STROKE}" stroke-width="3.2" stroke-linejoin="round"/>
        <path d="M46 18 Q49 21 52 18" stroke="${PALM_SHADE}" stroke-width="1.8" stroke-linecap="round"/>
        <!-- Curled 4 finger ridges on right -->
        <rect x="64" y="50" width="26" height="12.5" rx="6" fill="${PALM_SHADE}" stroke="${STROKE}" stroke-width="2.8"/>
        <rect x="65" y="62.5" width="27" height="12.5" rx="6" fill="${PALM_SHADE}" stroke="${STROKE}" stroke-width="2.8"/>
        <rect x="64" y="75" width="26" height="12.5" rx="6" fill="${PALM_SHADE}" stroke="${STROKE}" stroke-width="2.8"/>
        <rect x="62" y="87.5" width="24" height="12.5" rx="6" fill="${PALM_SHADE}" stroke="${STROKE}" stroke-width="2.8"/>
      `;
      return wrapSvg(inner, { ...opts, label: opts.label || 'Hand gesture 6: Fist with thumb extended' });
    }

    case 'fist':
    default: {
      // Closed fist for ready / countdown shake
      const inner = `
        ${wristAndPalmBase()}
        ${fingerCurled(33, 49, 13.5)}
        ${fingerCurled(47, 47, 13.5)}
        ${fingerCurled(61, 49, 13.5)}
        ${fingerCurled(74, 52, 13)}
        ${thumbTuckedAcross()}
      `;
      return wrapSvg(inner, { ...opts, label: opts.label || 'Closed fist ready' });
    }
  }
}
