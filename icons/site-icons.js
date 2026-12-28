/* All icons are hand-drawn monochrome SVGs (stroke/fill = currentColor only —
   no site brand colors), so they sit consistently inside Focus Lock's own
   dark/violet theme instead of looking like pasted-in logos. Every icon is a
   plain function returning markup, so it can be recolored purely with CSS
   `color` and animated purely with CSS (no baked-in fills). */

const SITE_ICON_SVG = {
  "youtube.com": `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="2" y="6" width="20" height="12" rx="4" stroke="currentColor" stroke-width="1.6"/>
    <path d="M10.5 9.5v5l4.3-2.5-4.3-2.5z" fill="currentColor"/>
  </svg>`,
  "instagram.com": `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="3" y="3" width="18" height="18" rx="5" stroke="currentColor" stroke-width="1.6"/>
    <circle cx="12" cy="12" r="4.2" stroke="currentColor" stroke-width="1.6"/>
    <circle cx="17.2" cy="6.8" r="1.1" fill="currentColor"/>
  </svg>`,
  "facebook.com": `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.6"/>
    <path d="M13.6 21v-6.8h2.1l.3-2.6h-2.4V9.9c0-.75.2-1.26 1.28-1.26h1.36V5.9c-.23-.03-1.03-.1-1.96-.1-1.94 0-3.27 1.18-3.27 3.36v1.9H8.9v2.6h2.1V21" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>
  </svg>`,
  "twitter.com": `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M4 4l7.1 9.3L4.4 20h2.1l5.9-5.9L16.8 20H20l-7.5-9.9L19 4h-2.1l-5.4 5.5L7.2 4H4z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
  </svg>`,
  "x.com": `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M4 4l7.1 9.3L4.4 20h2.1l5.9-5.9L16.8 20H20l-7.5-9.9L19 4h-2.1l-5.4 5.5L7.2 4H4z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/>
  </svg>`,
  "reddit.com": `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="12" cy="13.3" r="7" stroke="currentColor" stroke-width="1.6"/>
    <circle cx="9" cy="13.5" r="1" fill="currentColor"/>
    <circle cx="15" cy="13.5" r="1" fill="currentColor"/>
    <path d="M9 16.2c1 .8 2 1.1 3 1.1s2-.3 3-1.1" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
    <path d="M12 6.3V3.6M12 3.6l2.2 1" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
    <circle cx="14.6" cy="4.6" r="1" stroke="currentColor" stroke-width="1.1"/>
  </svg>`,
  "linkedin.com": `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="3" y="3" width="18" height="18" rx="3.5" stroke="currentColor" stroke-width="1.6"/>
    <circle cx="7.6" cy="8" r="1.15" fill="currentColor"/>
    <path d="M7.6 11v6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M12 17v-3.6c0-1.5 3.8-1.9 3.8 0V17M12 11v6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,
  "tiktok.com": `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M14 3.2c.5 1.9 1.8 3.1 3.8 3.3v2.4c-1.4 0-2.7-.4-3.8-1.2v6c0 2.7-2.2 4.7-4.7 4.4-2.1-.3-3.7-2.1-3.7-4.3 0-2.4 2-4.4 4.5-4.4.3 0 .5 0 .8.1v2.5a2 2 0 1 0 1.6 2V3.2H14z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
  </svg>`,
  "generic": `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.6"/>
    <path d="M3 12h18M12 3c2.4 2.4 3.6 5.6 3.6 9s-1.2 6.6-3.6 9c-2.4-2.4-3.6-5.6-3.6-9s1.2-6.6 3.6-9z" stroke="currentColor" stroke-width="1.3"/>
  </svg>`,
};

function getSiteIconSvg(domain) {
  if (!domain) return SITE_ICON_SVG.generic;
  const bare = domain.replace(/^www\./, "");
  return SITE_ICON_SVG[bare] || SITE_ICON_SVG.generic;
}

/* Feature grid icons — every one built from the same stroke weight / corner
   radius language so the grid reads as one custom icon set rather than mixed
   emoji. `anim` class hooks are used purely by CSS (see popup.html) so the
   whole set can pulse/draw-in without any per-icon JS. */
const FEATURE_ICON_SVG = {
  sitelimits: `<svg class="ico-anim ico-hourglass" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M6 3.5h12M6 20.5h12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    <path class="ico-glass" d="M7 3.5c0 4 3 5.5 5 6.5 2-1 5-2.5 5-6.5M7 20.5c0-4 3-5.5 5-6.5 2 1 5 2.5 5 6.5" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
    <circle class="ico-grain" cx="12" cy="12" r="0.9" fill="currentColor"/>
  </svg>`,
  aggregate: `<svg class="ico-anim ico-bars" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M4 20V4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M4 20h16" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    <rect class="bar bar1" x="7" y="13" width="2.6" height="7" rx="1" fill="currentColor"/>
    <rect class="bar bar2" x="11.7" y="9" width="2.6" height="11" rx="1" fill="currentColor"/>
    <rect class="bar bar3" x="16.4" y="5.5" width="2.6" height="14.5" rx="1" fill="currentColor"/>
  </svg>`,
  exceptions: `<svg class="ico-anim ico-shield" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M12 3.4l7 2.5v5.4c0 4.5-3 7.7-7 9.3-4-1.6-7-4.8-7-9.3V5.9l7-2.5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
    <path class="ico-check" d="M9 12l2 2 4-4.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,
  sections: `<svg class="ico-anim ico-scissors" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="6.5" cy="6.5" r="2.1" stroke="currentColor" stroke-width="1.6"/>
    <circle cx="6.5" cy="17.5" r="2.1" stroke="currentColor" stroke-width="1.6"/>
    <path class="ico-blade1" d="M8.2 8l11.8 11.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    <path class="ico-blade2" d="M8.2 16l11.8-11.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`,
  adblock: `<svg class="ico-anim ico-shield" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M12 3.4l7 2.5v5.4c0 4.5-3 7.7-7 9.3-4-1.6-7-4.8-7-9.3V5.9l7-2.5z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
    <path class="ico-slash" d="M8.6 8.6l6.8 6.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`,
  timetracker: `<svg class="ico-anim ico-clock" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="12" cy="12.5" r="8.3" stroke="currentColor" stroke-width="1.6"/>
    <path d="M12 3.6V2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
    <path class="ico-hand-min" d="M12 12.5V7.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    <path class="ico-hand-hr" d="M12 12.5l3.6 2.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`,
  breaktimer: `<svg class="ico-anim ico-clock" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="9.4" y="1.6" width="5.2" height="2" rx="1" fill="currentColor"/>
    <circle cx="12" cy="13.5" r="8" stroke="currentColor" stroke-width="1.6"/>
    <path class="ico-hand-min" d="M12 13.5V8.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    <path d="M12 13.5l3 1.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`,
  lock: `<svg class="ico-anim" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="5" y="10.5" width="14" height="9.5" rx="2.4" stroke="currentColor" stroke-width="1.6"/>
    <path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7" stroke="currentColor" stroke-width="1.6"/>
    <circle cx="12" cy="15" r="1.3" fill="currentColor"/>
  </svg>`,
  unlock: `<svg class="ico-anim" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="5" y="10.5" width="14" height="9.5" rx="2.4" stroke="currentColor" stroke-width="1.6"/>
    <path d="M8 10.5V7.8a4 4 0 0 1 7.6-1.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    <circle cx="12" cy="15" r="1.3" fill="currentColor"/>
  </svg>`,
  pomodoro: `<svg class="ico-anim ico-tomato" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path class="ico-leaf" d="M12 5c-.8-1.7-2.6-2.4-4.1-1.9.4 1.5 1.8 2.6 3.4 2.7M12 5c.8-1.7 2.6-2.4 4.1-1.9-.4 1.5-1.8 2.6-3.4 2.7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="12" cy="13.3" r="7.4" stroke="currentColor" stroke-width="1.6"/>
    <path class="ico-hand-min" d="M12 13.3V8.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`,
  pie: `<svg class="ico-anim" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="12" cy="12" r="8.4" stroke="currentColor" stroke-width="1.6"/>
    <path class="ico-pie-fill" d="M12 12 L12 3.6 A8.4 8.4 0 0 1 20.4 12 Z" fill="currentColor" opacity="0.28"/>
    <path class="ico-pie-sweep" d="M12 12 L12 3.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`,
};

function getFeatureIconSvg(key) {
  return FEATURE_ICON_SVG[key] || "";
}
