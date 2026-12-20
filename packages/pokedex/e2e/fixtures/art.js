/**
 * Original creature illustrations for the fixture catalogue, drawn as SVG
 * from each creature's own data: PokeAPI-style shape, colour and genus pick
 * the body plan, colour and details (ears, horns, fins, wings, shell). No
 * external artwork is used; the same input always gives the same picture.
 */

const BODY = {
  green: '#5bb86a',
  red: '#e8643f',
  blue: '#4d8ee6',
  brown: '#b07a4a',
  yellow: '#f4cf3f',
  white: '#e9eef6',
  purple: '#9a72d6',
  pink: '#f39abf'
};

const HABITAT = {
  forest: '#1f3d2a',
  mountain: '#2a3242',
  'waters-edge': '#163a40',
  sea: '#132f4d',
  cave: '#2b2238',
  grassland: '#33391c',
  urban: '#2d2d33',
  'rough-terrain': '#3b2c1e',
  rare: '#24204a'
};

const INK = '#1b1b28';

function mix(hex, target, f) {
  const a = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const b = [1, 3, 5].map((i) => parseInt(target.slice(i, i + 2), 16));
  return (
    '#' +
    a
      .map((v, i) =>
        Math.round(v + (b[i] - v) * f)
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  );
}

const lighten = (hex, f) => mix(hex, '#ffffff', f);
const darken = (hex, f) => mix(hex, '#000000', f);

function eye(x, y, r) {
  return (
    `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 1.15}" fill="#fff" stroke="${INK}" stroke-width="2.5"/>` +
    `<circle cx="${x + r * 0.2}" cy="${y + r * 0.15}" r="${r * 0.58}" fill="${INK}"/>` +
    `<circle cx="${x + r * 0.42}" cy="${y - r * 0.12}" r="${r * 0.22}" fill="#fff"/>`
  );
}

const cheeks = (p, pts) =>
  pts.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5.5" fill="${p.accent}" opacity="0.85"/>`).join('');

function quadruped(p, genus) {
  const g = genus.toLowerCase();
  const s = `stroke="${p.line}" stroke-width="4" stroke-linejoin="round"`;
  let tail = '';
  let ears;
  let top = '';
  if (/bear/.test(g)) {
    tail = `<circle cx="182" cy="128" r="10" fill="${p.body}" ${s}/>`;
    ears = `<circle cx="54" cy="74" r="13" fill="${p.body}" ${s}/><circle cx="54" cy="74" r="6" fill="${p.accent}"/><circle cx="102" cy="72" r="13" fill="${p.body}" ${s}/><circle cx="102" cy="72" r="6" fill="${p.accent}"/>`;
  } else if (/\b(ox|ram)\b/.test(g)) {
    tail = `<path d="M182 132 q16 10 10 30" fill="none" stroke="${p.line}" stroke-width="5" stroke-linecap="round"/>`;
    ears = `<ellipse cx="46" cy="92" rx="12" ry="7" fill="${p.body}" ${s}/><ellipse cx="110" cy="90" rx="12" ry="7" fill="${p.body}" ${s}/>`;
    top = /ram/.test(g)
      ? `<path d="M58 76 C32 64 28 104 52 102" fill="none" stroke="${p.accent}" stroke-width="10" stroke-linecap="round"/><path d="M98 74 C124 62 128 102 104 100" fill="none" stroke="${p.accent}" stroke-width="10" stroke-linecap="round"/>`
      : `<path d="M58 78 Q36 70 38 46" fill="none" stroke="${p.belly}" stroke-width="9" stroke-linecap="round"/><path d="M98 76 Q120 68 118 44" fill="none" stroke="${p.belly}" stroke-width="9" stroke-linecap="round"/>`;
  } else if (/deer/.test(g)) {
    tail = `<ellipse cx="184" cy="124" rx="9" ry="6" fill="${p.belly}" ${s}/>`;
    ears = `<ellipse cx="50" cy="80" rx="13" ry="7" transform="rotate(-30 50 80)" fill="${p.body}" ${s}/><ellipse cx="106" cy="78" rx="13" ry="7" transform="rotate(30 106 78)" fill="${p.body}" ${s}/>`;
    top = `<g fill="none" stroke="${p.accent}" stroke-width="6" stroke-linecap="round"><path d="M66 72 L56 36 M58 48 L44 40 M60 58 L70 46"/><path d="M90 70 L100 34 M98 46 L112 38 M96 56 L86 44"/></g>`;
  } else {
    const tip = /fox/.test(g) ? p.belly : p.accent;
    tail = `<path d="M176 132 C206 120 212 82 192 64" fill="none" stroke="${p.line}" stroke-width="20" stroke-linecap="round"/><path d="M176 132 C206 120 212 82 192 64" fill="none" stroke="${p.body}" stroke-width="13" stroke-linecap="round"/><circle cx="192" cy="64" r="10" fill="${tip}" ${s}/>`;
    ears = `<path d="M50 86 L44 40 L80 70 Z" fill="${p.body}" ${s}/><path d="M54 78 L51 54 L70 70 Z" fill="${p.accent}"/><path d="M90 70 L114 40 L110 88 Z" fill="${p.body}" ${s}/><path d="M97 72 L110 54 L108 80 Z" fill="${p.accent}"/>`;
  }
  if (/thorn/.test(g)) {
    top += [96, 118, 140, 162]
      .map((x) => `<path d="M${x - 9} 112 L${x} 86 L${x + 9} 112 Z" fill="${p.accent}" ${s}/>`)
      .join('');
  }
  if (/grove/.test(g)) {
    top += [0, 1, 2, 3, 4, 5]
      .map((i) => {
        const a = -150 + i * 34;
        return `<ellipse cx="78" cy="104" rx="12" ry="26" transform="rotate(${a} 78 104) translate(0 -38)" fill="${p.accent}" ${s}/>`;
      })
      .join('');
  }
  const legs = [84, 106, 142, 164]
    .map((x, i) => `<rect x="${x}" y="148" width="18" height="40" rx="9" fill="${i % 2 ? p.body : p.shade}" ${s}/>`)
    .join('');
  return (
    tail +
    legs +
    `<ellipse cx="130" cy="140" rx="58" ry="34" fill="${p.body}" ${s}/>` +
    `<ellipse cx="124" cy="154" rx="34" ry="13" fill="${p.belly}"/>` +
    top +
    ears +
    `<circle cx="78" cy="104" r="36" fill="${p.body}" ${s}/>` +
    `<ellipse cx="80" cy="120" rx="18" ry="12" fill="${p.belly}"/>` +
    eye(66, 100, 7.5) +
    eye(94, 100, 7.5) +
    `<ellipse cx="80" cy="116" rx="5" ry="3.5" fill="${INK}"/>` +
    cheeks(p, [
      [56, 116],
      [104, 116]
    ])
  );
}

function upright(p) {
  const s = `stroke="${p.line}" stroke-width="4" stroke-linejoin="round"`;
  return (
    `<ellipse cx="98" cy="196" rx="20" ry="10" fill="${p.shade}" ${s}/><ellipse cx="142" cy="196" rx="20" ry="10" fill="${p.shade}" ${s}/>` +
    `<ellipse cx="72" cy="146" rx="13" ry="26" transform="rotate(22 72 146)" fill="${p.body}" ${s}/><ellipse cx="168" cy="146" rx="13" ry="26" transform="rotate(-22 168 146)" fill="${p.body}" ${s}/>` +
    `<ellipse cx="120" cy="150" rx="46" ry="48" fill="${p.body}" ${s}/>` +
    `<ellipse cx="120" cy="160" rx="28" ry="30" fill="${p.belly}"/>` +
    `<path d="M120 46 C106 34 114 18 124 10 C124 24 140 28 130 46 Z" fill="${p.accent}" ${s}/>` +
    `<circle cx="92" cy="58" r="13" fill="${p.body}" ${s}/><circle cx="92" cy="58" r="6" fill="${p.accent}"/><circle cx="148" cy="58" r="13" fill="${p.body}" ${s}/><circle cx="148" cy="58" r="6" fill="${p.accent}"/>` +
    `<circle cx="120" cy="84" r="36" fill="${p.body}" ${s}/>` +
    `<ellipse cx="120" cy="100" rx="16" ry="11" fill="${p.belly}"/>` +
    eye(106, 80, 7) +
    eye(134, 80, 7) +
    `<ellipse cx="120" cy="96" rx="5" ry="3.5" fill="${INK}"/>` +
    cheeks(p, [
      [96, 96],
      [144, 96]
    ])
  );
}

function humanoid(p) {
  const s = `stroke="${p.line}" stroke-width="4" stroke-linejoin="round"`;
  return (
    `<rect x="98" y="158" width="18" height="42" rx="9" fill="${p.shade}" ${s}/><rect x="124" y="158" width="18" height="42" rx="9" fill="${p.shade}" ${s}/>` +
    `<rect x="62" y="104" width="18" height="56" rx="9" transform="rotate(14 71 132)" fill="${p.body}" ${s}/><rect x="160" y="104" width="18" height="56" rx="9" transform="rotate(-14 169 132)" fill="${p.body}" ${s}/>` +
    `<rect x="82" y="96" width="76" height="76" rx="32" fill="${p.body}" ${s}/>` +
    `<path d="M98 120 L142 120 L132 158 L108 158 Z" fill="${p.belly}"/>` +
    `<path d="M120 40 C96 30 92 8 104 4 C114 16 126 22 120 40 Z" fill="${p.accent}" ${s}/><path d="M122 40 C140 26 154 30 156 14 C140 12 126 22 122 40 Z" fill="${p.accent}" ${s}/>` +
    `<circle cx="120" cy="70" r="32" fill="${p.body}" ${s}/>` +
    `<rect x="98" y="58" width="44" height="18" rx="9" fill="${p.shade}"/>` +
    eye(108, 67, 6.5) +
    eye(132, 67, 6.5) +
    `<path d="M112 86 Q120 92 128 86" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`
  );
}

function arms(p) {
  const s = `stroke="${p.line}" stroke-width="4" stroke-linejoin="round"`;
  const claw = (x, dir) =>
    `<ellipse cx="${x}" cy="164" rx="26" ry="18" fill="${p.shade}" ${s}/>` +
    [0, 1, 2]
      .map(
        (i) => `<path d="M${x + dir * 14} ${150 + i * 12} l${dir * 18} -4 l${-dir * 14} 10 Z" fill="${p.belly}" ${s}/>`
      )
      .join('');
  return (
    `<ellipse cx="120" cy="134" rx="58" ry="56" fill="${p.body}" ${s}/>` +
    `<ellipse cx="120" cy="156" rx="36" ry="28" fill="${p.belly}"/>` +
    claw(66, -1) +
    claw(174, 1) +
    `<path d="M88 112 l14 4 M152 112 l-14 4" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>` +
    `<ellipse cx="120" cy="128" rx="17" ry="12" fill="${p.accent}" ${s}/>` +
    cheeks(p, [
      [90, 132],
      [150, 132]
    ])
  );
}

function fish(p, genus) {
  const g = genus.toLowerCase();
  const s = `stroke="${p.line}" stroke-width="4" stroke-linejoin="round"`;
  if (/ray/.test(g)) {
    return (
      `<path d="M128 156 C150 180 176 196 206 204" fill="none" stroke="${p.line}" stroke-width="7" stroke-linecap="round"/>` +
      `<path d="M120 62 C150 84 186 104 204 124 C176 140 148 160 120 172 C92 160 64 140 36 124 C54 104 90 84 120 62 Z" fill="${p.body}" ${s}/>` +
      `<path d="M120 92 C140 104 158 116 168 124 C150 134 134 144 120 150 C106 144 90 134 72 124 C82 116 100 104 120 92 Z" fill="${p.belly}"/>` +
      eye(104, 108, 7) +
      eye(136, 108, 7) +
      `<path d="M112 130 Q120 136 128 130" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>` +
      [60, 180].map((x) => `<circle cx="${x}" cy="122" r="5" fill="${p.accent}"/>`).join('')
    );
  }
  if (/seal/.test(g)) {
    return (
      `<path d="M174 150 L210 128 L204 156 L212 182 Z" fill="${p.shade}" ${s}/>` +
      `<ellipse cx="128" cy="146" rx="62" ry="38" fill="${p.body}" ${s}/>` +
      `<ellipse cx="118" cy="162" rx="40" ry="16" fill="${p.belly}"/>` +
      `<ellipse cx="110" cy="184" rx="22" ry="9" transform="rotate(-18 110 184)" fill="${p.shade}" ${s}/>` +
      `<circle cx="76" cy="112" r="34" fill="${p.body}" ${s}/>` +
      `<ellipse cx="70" cy="126" rx="16" ry="11" fill="${p.belly}"/>` +
      eye(62, 106, 7.5) +
      eye(90, 106, 7.5) +
      `<ellipse cx="70" cy="122" rx="5" ry="3.5" fill="${INK}"/>` +
      `<path d="M54 126 l-20 -4 M54 130 l-20 4 M86 126 l20 -4 M86 130 l20 4" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>` +
      `<circle cx="150" cy="128" r="6" fill="${p.accent}"/><circle cx="168" cy="140" r="4" fill="${p.accent}"/>`
    );
  }
  const whiskers = /catfish/.test(g)
    ? `<path d="M54 132 C36 136 26 150 30 162 M56 138 C44 146 42 160 48 168" fill="none" stroke="${p.line}" stroke-width="3" stroke-linecap="round"/>`
    : '';
  const sparkle = /glimmer/.test(g)
    ? `<path d="M184 66 l4 10 l10 4 l-10 4 l-4 10 l-4 -10 l-10 -4 l10 -4 Z" fill="${p.accent}"/><path d="M44 72 l3 7 l7 3 l-7 3 l-3 7 l-3 -7 l-7 -3 l7 -3 Z" fill="${p.accent}"/>`
    : '';
  return (
    sparkle +
    `<path d="M164 126 L208 94 L198 126 L208 158 Z" fill="${p.accent}" ${s}/>` +
    `<path d="M92 92 Q118 54 146 94 Z" fill="${p.accent}" ${s}/>` +
    `<ellipse cx="112" cy="126" rx="64" ry="42" fill="${p.body}" ${s}/>` +
    `<ellipse cx="106" cy="146" rx="42" ry="16" fill="${p.belly}"/>` +
    [0, 1, 2]
      .map(
        (i) =>
          `<path d="M${128 + i * 16} 108 q8 12 0 24" fill="none" stroke="${p.shade}" stroke-width="3" stroke-linecap="round"/>`
      )
      .join('') +
    `<path d="M104 150 q12 18 -4 26 q-6 -14 4 -26 Z" fill="${p.accent}" ${s}/>` +
    eye(76, 114, 11) +
    `<path d="M52 134 Q60 140 68 136" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>` +
    whiskers
  );
}

function ball(p, genus) {
  const g = genus.toLowerCase();
  const s = `stroke="${p.line}" stroke-width="4" stroke-linejoin="round"`;
  if (/puff/.test(g)) {
    const bumps = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      return `<circle cx="${(120 + Math.cos(a) * 52).toFixed(1)}" cy="${(128 + Math.sin(a) * 52).toFixed(1)}" r="22" fill="${p.body}" ${s}/>`;
    }).join('');
    return (
      `<circle cx="120" cy="128" r="74" fill="${p.accent}" opacity="0.18"/>` +
      bumps +
      `<circle cx="120" cy="128" r="56" fill="${p.body}"/>` +
      eye(104, 124, 8) +
      eye(136, 124, 8) +
      `<path d="M112 144 Q120 150 128 144" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>` +
      cheeks(p, [
        [92, 142],
        [148, 142]
      ])
    );
  }
  return (
    `<ellipse cx="98" cy="190" rx="16" ry="9" fill="${p.shade}" ${s}/><ellipse cx="142" cy="190" rx="16" ry="9" fill="${p.shade}" ${s}/>` +
    `<path d="M70 120 L92 72 L146 64 L180 104 L176 160 L132 186 L82 174 L62 150 Z" fill="${p.body}" ${s}/>` +
    `<path d="M92 72 L112 104 L146 64 M112 104 L180 104 M112 104 L82 174 M146 132 L176 160" fill="none" stroke="${p.shade}" stroke-width="3"/>` +
    `<circle cx="152" cy="86" r="7" fill="${p.accent}"/><circle cx="84" cy="150" r="5" fill="${p.accent}"/>` +
    eye(104, 128, 8) +
    eye(136, 128, 8) +
    `<path d="M112 150 Q120 156 128 150" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`
  );
}

function squiggle(p, genus) {
  const g = genus.toLowerCase();
  const s = `stroke="${p.line}" stroke-width="4" stroke-linejoin="round"`;
  if (/snail/.test(g)) {
    return (
      `<path d="M40 188 C40 160 80 158 120 164 L196 168 C206 176 200 192 186 192 L52 194 C44 194 40 192 40 188 Z" fill="${p.belly}" ${s}/>` +
      `<circle cx="136" cy="122" r="52" fill="${p.body}" ${s}/>` +
      `<path d="M136 122 m0 -8 a8 8 0 1 1 -8 8 a16 16 0 1 1 16 16 a26 26 0 1 1 -26 -26 a38 38 0 1 1 38 38" fill="none" stroke="${p.shade}" stroke-width="6" stroke-linecap="round"/>` +
      `<circle cx="118" cy="96" r="8" fill="${p.accent}"/><circle cx="160" cy="146" r="6" fill="${p.accent}"/>` +
      `<path d="M58 168 L48 124 M74 166 L74 122" stroke="${p.line}" stroke-width="4" stroke-linecap="round"/>` +
      eye(48, 120, 7) +
      eye(74, 118, 7) +
      `<path d="M54 178 Q62 184 70 178" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`
    );
  }
  if (/larva/.test(g)) {
    const segs = [196, 170, 144, 118]
      .map(
        (x, i) =>
          `<rect x="${x - 3}" y="${170 - i * 4}" width="6" height="16" rx="3" fill="${p.line}"/><circle cx="${x}" cy="${150 - i * 6}" r="${22 + i * 2}" fill="${i % 2 ? p.body : p.shade}" ${s}/>`
      )
      .join('');
    return (
      segs +
      `<circle cx="84" cy="118" r="34" fill="${p.body}" ${s}/>` +
      `<path d="M74 86 C66 66 76 54 86 48 C86 62 98 70 92 86 Z" fill="${p.accent}" ${s}/>` +
      eye(72, 114, 8) +
      eye(98, 114, 8) +
      `<path d="M76 134 Q85 140 94 134" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>`
    );
  }
  return (
    `<path d="M196 196 C206 160 166 150 128 162 C90 174 52 160 64 126 C74 98 126 108 150 92" fill="none" stroke="${p.line}" stroke-width="34" stroke-linecap="round"/>` +
    `<path d="M196 196 C206 160 166 150 128 162 C90 174 52 160 64 126 C74 98 126 108 150 92" fill="none" stroke="${p.body}" stroke-width="26" stroke-linecap="round"/>` +
    `<path d="M196 196 C206 160 166 150 128 162 C90 174 52 160 64 126" fill="none" stroke="${p.accent}" stroke-width="5" stroke-dasharray="4 14" stroke-linecap="round"/>` +
    `<ellipse cx="160" cy="80" rx="34" ry="26" fill="${p.body}" ${s}/>` +
    `<path d="M188 88 l18 4 l-6 -8 l8 -4 Z" fill="${p.accent}"/>` +
    eye(150, 74, 7) +
    eye(174, 74, 7)
  );
}

function bugWings(p, genus) {
  const g = genus.toLowerCase();
  const s = `stroke="${p.line}" stroke-width="4" stroke-linejoin="round"`;
  const antennae = `<path d="M110 70 C100 44 88 38 80 40 M130 70 C140 44 152 38 160 40" fill="none" stroke="${p.line}" stroke-width="4" stroke-linecap="round"/><circle cx="80" cy="40" r="6" fill="${p.accent}"/><circle cx="160" cy="40" r="6" fill="${p.accent}"/>`;
  if (/moth/.test(g)) {
    const wing = (cx, cy, rx, ry, rot) =>
      `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${rot} ${cx} ${cy})" fill="${p.body}" ${s}/>` +
      `<circle cx="${cx}" cy="${cy}" r="${ry * 0.45}" fill="${p.accent}"/><circle cx="${cx}" cy="${cy}" r="${ry * 0.2}" fill="${INK}"/>`;
    return (
      wing(70, 106, 46, 32, -30) +
      wing(170, 106, 46, 32, 30) +
      wing(82, 162, 32, 22, 28) +
      wing(158, 162, 32, 22, -28) +
      antennae +
      `<ellipse cx="120" cy="140" rx="20" ry="52" fill="${p.shade}" ${s}/>` +
      `<circle cx="120" cy="88" r="24" fill="${p.belly}" ${s}/>` +
      eye(111, 86, 6) +
      eye(129, 86, 6)
    );
  }
  if (/beetle/.test(g)) {
    return (
      `<ellipse cx="74" cy="112" rx="34" ry="16" transform="rotate(-30 74 112)" fill="#ffffff" opacity="0.55" ${s}/><ellipse cx="166" cy="112" rx="34" ry="16" transform="rotate(30 166 112)" fill="#ffffff" opacity="0.55" ${s}/>` +
      [128, 150, 172]
        .map(
          (y) =>
            `<path d="M84 ${y} l-24 8 M156 ${y} l24 8" stroke="${p.line}" stroke-width="5" stroke-linecap="round"/>`
        )
        .join('') +
      `<ellipse cx="120" cy="146" rx="50" ry="54" fill="${p.body}" ${s}/>` +
      `<path d="M120 96 L120 198" stroke="${p.line}" stroke-width="4"/>` +
      `<path d="M98 132 l8 -12 l2 12 l8 -12 M136 156 l8 -12 l2 12 l8 -12" fill="none" stroke="${p.accent}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>` +
      antennae +
      `<circle cx="120" cy="88" r="26" fill="${p.shade}" ${s}/>` +
      eye(110, 86, 6.5) +
      eye(130, 86, 6.5)
    );
  }
  return (
    `<path d="M112 120 C70 60 30 70 34 104 C38 132 82 136 112 128 Z" fill="${p.accent}" opacity="0.6" ${s}/>` +
    `<path d="M128 120 C170 60 210 70 206 104 C202 132 158 136 128 128 Z" fill="${p.accent}" opacity="0.6" ${s}/>` +
    `<path d="M112 140 C80 160 64 186 84 194 C100 198 114 170 116 146 Z" fill="${p.body}" opacity="0.7" ${s}/>` +
    `<path d="M128 140 C160 160 176 186 156 194 C140 198 126 170 124 146 Z" fill="${p.body}" opacity="0.7" ${s}/>` +
    antennae +
    `<ellipse cx="120" cy="146" rx="13" ry="46" fill="${p.shade}" ${s}/>` +
    `<circle cx="120" cy="90" r="22" fill="${p.body}" ${s}/>` +
    eye(111, 88, 6) +
    eye(129, 88, 6)
  );
}

function wings(p, genus) {
  const g = genus.toLowerCase();
  const s = `stroke="${p.line}" stroke-width="4" stroke-linejoin="round"`;
  const feet = `<path d="M104 196 l-6 8 M104 196 l0 10 M104 196 l6 8 M136 196 l-6 8 M136 196 l0 10 M136 196 l6 8" stroke="${p.accent}" stroke-width="4" stroke-linecap="round"/><path d="M104 182 L104 196 M136 182 L136 196" stroke="${p.accent}" stroke-width="5"/>`;
  if (/owl/.test(g)) {
    return (
      feet +
      `<path d="M78 82 L70 46 L100 70 Z M162 82 L170 46 L140 70 Z" fill="${p.body}" ${s}/>` +
      `<ellipse cx="120" cy="132" rx="56" ry="60" fill="${p.body}" ${s}/>` +
      `<path d="M70 124 C50 150 60 178 86 182 C80 160 82 140 70 124 Z M170 124 C190 150 180 178 154 182 C160 160 158 140 170 124 Z" fill="${p.shade}" ${s}/>` +
      `<ellipse cx="120" cy="156" rx="30" ry="30" fill="${p.belly}"/>` +
      `<circle cx="98" cy="108" r="20" fill="${p.accent}" opacity="0.9"/><circle cx="142" cy="108" r="20" fill="${p.accent}" opacity="0.9"/>` +
      eye(98, 108, 12) +
      eye(142, 108, 12) +
      `<path d="M112 124 L128 124 L120 138 Z" fill="#f2b33d" ${s}/>`
    );
  }
  const spread = /gull|gale/.test(g);
  const gust = /gale/.test(g)
    ? `<g fill="none" stroke="${p.belly}" stroke-width="4" stroke-linecap="round" opacity="0.8"><path d="M24 64 q30 -14 56 0"/><path d="M160 40 q26 -12 50 0"/><path d="M178 196 q20 -10 40 0"/></g>`
    : '';
  const wing = spread
    ? `<path d="M96 130 C70 100 36 92 14 104 C40 112 60 128 92 150 Z" fill="${p.shade}" ${s}/><path d="M144 130 C170 100 204 92 226 104 C200 112 180 128 148 150 Z" fill="${p.shade}" ${s}/>`
    : `<path d="M150 128 C186 118 204 140 196 170 C176 164 160 156 146 150 Z" fill="${p.shade}" ${s}/>`;
  return (
    gust +
    feet +
    `<path d="M64 150 L34 166 L42 142 Z" fill="${p.accent}" ${s}/>` +
    wing +
    `<ellipse cx="116" cy="146" rx="52" ry="42" fill="${p.body}" ${s}/>` +
    `<ellipse cx="110" cy="160" rx="30" ry="18" fill="${p.belly}"/>` +
    `<path d="M136 72 C140 52 156 46 164 50 C152 56 150 66 152 76 Z" fill="${p.accent}" ${s}/>` +
    `<circle cx="140" cy="98" r="32" fill="${p.body}" ${s}/>` +
    `<path d="M168 96 L196 104 L168 112 Z" fill="#f2b33d" ${s}/>` +
    eye(132, 92, 7) +
    eye(154, 92, 7) +
    cheeks(p, [[124, 110]])
  );
}

function blob(p, genus, id) {
  const s = `stroke="${p.line}" stroke-width="4" stroke-linejoin="round"`;
  return (
    `<radialGradient id="glow-${id}"><stop offset="0" stop-color="${p.accent}" stop-opacity="0.55"/><stop offset="1" stop-color="${p.accent}" stop-opacity="0"/></radialGradient>` +
    `<circle cx="120" cy="120" r="92" fill="url(#glow-${id})"/>` +
    `<path d="M60 186 L60 116 C60 70 90 48 120 48 C150 48 180 70 180 116 L180 186 L166 172 L152 188 L138 172 L120 190 L102 172 L88 188 L74 172 Z" fill="${p.body}" opacity="0.92" ${s}/>` +
    `<ellipse cx="96" cy="84" rx="12" ry="18" fill="${p.belly}" opacity="0.5"/>` +
    eye(104, 116, 10) +
    eye(138, 116, 10) +
    `<ellipse cx="121" cy="146" rx="9" ry="7" fill="${INK}"/>`
  );
}

const DRAW = { quadruped, upright, humanoid, arms, fish, ball, squiggle, 'bug-wings': bugWings, wings, blob };

/**
 * @param {{id: number|string, colour: string, shape: string, habitat: string,
 *   genus: string, accent: string, scale?: number}} c   scale: 0.8 for a first stage up to 1 for the last
 */
function creatureSvg(c) {
  const body = BODY[c.colour] || '#9aa3b2';
  const p = {
    body,
    belly: lighten(body, 0.55),
    shade: darken(body, 0.18),
    line: darken(body, 0.55),
    accent: c.accent
  };
  const draw = DRAW[c.shape] || ball;
  const bg = HABITAT[c.habitat] || '#262626';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
<defs><radialGradient id="bg-${c.id}" cx="0.5" cy="0.42" r="0.75"><stop offset="0" stop-color="${lighten(bg, 0.12)}"/><stop offset="1" stop-color="${darken(bg, 0.35)}"/></radialGradient></defs>
<rect width="240" height="240" rx="24" fill="url(#bg-${c.id})"/>
<ellipse cx="120" cy="210" rx="64" ry="9" fill="#000" opacity="0.35"/>
<g transform="translate(120 206) scale(${c.scale || 1}) translate(-120 -206)">${draw(p, c.genus || '', c.id)}</g>
</svg>`;
}

module.exports = { creatureSvg };
