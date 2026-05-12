/**
 * image-sets.js
 *
 * Curated image sets per focus / persona.
 * Each set defines hero, secondary, and up to 3 card images.
 *
 * To swap in real photos: replace placehold.co URLs with Unsplash/Pexels CDN links.
 * Example Unsplash pattern: https://images.unsplash.com/photo-{ID}?auto=format&fit=crop&w=1600&q=80
 */

const BASE = 'https://placehold.co';

function img(w, h, bg, fg, label) {
  const text = encodeURIComponent(label);
  return `${BASE}/${w}x${h}/${bg}/${fg}/png?text=${text}`;
}

// ── Image set factory ─────────────────────────────────────────────────────────
function set(bg, fg, labels) {
  const [hero, secondary, c1, c2, c3] = labels;
  return {
    hero:      { src: img(1600, 900,  bg, fg, hero),      srcMobile: img(800, 450, bg, fg, hero),      alt: hero },
    secondary: { src: img(800,  600,  bg, fg, secondary), alt: secondary },
    cards: [
      { src: img(400, 300, bg, fg, c1), alt: c1 },
      { src: img(400, 300, bg, fg, c2), alt: c2 },
      { src: img(400, 300, bg, fg, c3), alt: c3 },
    ],
  };
}

// ── Sets keyed by focus ───────────────────────────────────────────────────────
export const FOCUS_IMAGES = {
  speed: set(
    'ff5722', 'ffffff',
    ['Sprint+to+Glory', 'Aero+Carbon+Detail', 'Track+Sprint', 'Wind+Tunnel', 'Finish+Line'],
  ),
  climbing: set(
    '2d6a4f', 'ffffff',
    ['Conquer+the+Col', 'Lightweight+Carbon+Frame', 'Mountain+Pass', 'Col+du+Tourmalet', 'Summit+View'],
  ),
  endurance: set(
    '1d3557', 'a8dadc',
    ['Gran+Fondo+Ready', 'All-Day+Geometry', 'Peloton+Ride', 'Long+Road', 'Scenic+Route'],
  ),
  style: set(
    '6d2d92', 'f8e1ff',
    ['Premium+Aesthetic', 'Carbon+Sculpture', 'Designer+Colourway', 'Studio+Shot', 'Detail+Finish'],
  ),
};

// ── Sets keyed by persona (used when no focus is set) ────────────────────────
export const PERSONA_IMAGES = {
  pro: set(
    '212121', 'ff5722',
    ['Pro+Peloton', 'Race+Spec+Build', 'WorldTour+Speed', 'Power+Data', 'Race+Day'],
  ),
  amateur: set(
    'ff9800', '212121',
    ['Club+Ride', 'Weekend+Warrior', 'Group+Cycling', 'Coffee+Stop', 'Sportive+Fun'],
  ),
  beginner: set(
    '00bcd4', 'ffffff',
    ['Start+Your+Journey', 'First+Road+Bike', 'Scenic+Beginner+Route', 'Learn+to+Ride', 'Join+the+Fun'],
  ),
};

// ── Default fallback ──────────────────────────────────────────────────────────
export const DEFAULT_IMAGES = set(
  '0d6efd', 'ffffff',
  ['Cycling+Hero+Shot', 'Carbon+Frame+Detail', 'Epic+Routes', 'Pro+Gear', 'Join+the+Peloton'],
);

/**
 * Pick the right image set based on active params.
 * Priority: focus > persona > default
 */
export function resolveImageSet(params) {
  const { focus, persona } = params;
  return FOCUS_IMAGES[focus] || PERSONA_IMAGES[persona] || DEFAULT_IMAGES;
}
