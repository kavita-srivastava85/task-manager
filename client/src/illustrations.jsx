/** Royalty-safe inline SVG illustrations for home hero + Mine empty state.
 * Desk scene is intentionally a different composition from the photo ref
 * (angled laptop, notepad, white mug, plant) — same spirit, not a copy.
 */

export function DeskScene({ className = '' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 300 188"
      width="300"
      height="188"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* soft window light / backdrop */}
      <ellipse cx="210" cy="78" rx="86" ry="58" fill="#ede0f3" opacity="0.85" />
      <ellipse cx="118" cy="126" rx="110" ry="42" fill="#e5d8ee" opacity="0.45" />
      <path
        d="M188 18c28 8 48 28 52 58"
        stroke="#c9b5d4"
        strokeWidth="10"
        strokeLinecap="round"
        opacity="0.35"
      />

      {/* desk surface — shallow perspective */}
      <path
        d="M12 148c28-12 78-20 138-20s110 8 138 20v14c-28 10-78 16-138 16S40 172 12 162v-14Z"
        fill="#c9b5d4"
        opacity="0.4"
      />
      <path
        d="M22 146c26-10 72-16 128-16s102 6 128 16v8c-26 8-72 14-128 14S48 162 22 154v-8Z"
        fill="#faf6fb"
      />

      {/* notepad + pen (instead of colorful book stack on the left) */}
      <g transform="translate(26 96)">
        <rect x="2" y="8" width="62" height="48" rx="5" fill="#ffffff" stroke="#c9b5d4" strokeWidth="2" />
        <rect x="0" y="6" width="62" height="48" rx="5" fill="#f7f0fa" stroke="#ad8fbc" strokeWidth="1.5" />
        <path d="M12 20h38M12 30h34M12 40h28" stroke="#c9b5d4" strokeWidth="2.2" strokeLinecap="round" />
        <rect x="48" y="0" width="6" height="38" rx="3" fill="#79558C" transform="rotate(18 51 19)" />
        <rect x="49.5" y="-2" width="3" height="8" rx="1.5" fill="#F6C945" transform="rotate(18 51 2)" />
      </g>

      {/* angled open laptop — lid tilted back, base foreshortened */}
      <g transform="translate(96 42)">
        {/* lid / screen */}
        <path
          d="M38 8 148 0l6 68-114 12z"
          fill="#4a3558"
        />
        <path
          d="M46 14 140 7.2l4.2 52.5-98.5 10.2z"
          fill="#efe6f4"
        />
        {/* soft UI on screen */}
        <path d="M58 28h36" stroke="#c9b5d4" strokeWidth="5" strokeLinecap="round" />
        <path d="M58 40h48" stroke="#e5d8ee" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M58 50h40" stroke="#e5d8ee" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="128" cy="28" r="7" fill="#e5d8ee" />
        <circle cx="128" cy="28" r="4" fill="#ad8fbc" />
        {/* hinge / keyboard deck */}
        <path
          d="M18 82h148c3 0 5 2.4 4.2 5.1L164 104H22l-5.8-16.9C15.4 84.4 17.2 82 20 82Z"
          fill="#59396F"
        />
        <path d="M58 90h68" stroke="#79558C" strokeWidth="3" strokeLinecap="round" opacity="0.75" />
        {/* front edge highlight */}
        <path d="M24 102h138" stroke="#9470a6" strokeWidth="1.5" opacity="0.45" />
      </g>

      {/* two hardcover books — blue + warm tan, tucked under right edge */}
      <g transform="translate(78 128) rotate(-4)">
        <rect x="0" y="10" width="54" height="10" rx="2.5" fill="#d6b98c" />
        <rect x="2" y="2" width="50" height="10" rx="2.5" fill="#93c5fd" />
        <path d="M8 6h16" stroke="#dbeafe" strokeWidth="2" strokeLinecap="round" opacity="0.9" />
        <path d="M6 14h14" stroke="#f5e6c8" strokeWidth="2" strokeLinecap="round" opacity="0.85" />
      </g>

      {/* plant in white pot — behind / right of desk cluster */}
      <g transform="translate(250 52)">
        <ellipse cx="20" cy="68" rx="16" ry="6" fill="#c9b5d4" opacity="0.35" />
        <path d="M8 52h24l-2.5 20H10.5L8 52Z" fill="#ffffff" stroke="#c9b5d4" strokeWidth="1.6" />
        <path d="M10 52h20l-1 8H11l-1-8Z" fill="#f7f0fa" />
        <path d="M20 52c-3-16 9-26 9-26s9 12 1 26" fill="#4ade80" />
        <path d="M20 52c3-18-11-28-11-28s-7 14 2 28" fill="#22c55e" />
        <path d="M20 50c-7-12-1-26-1-26s12 10 7 26" fill="#86efac" />
        <path d="M20 48c4-10 12-14 12-14s2 12-6 18" fill="#34d399" opacity="0.9" />
      </g>

      {/* white ceramic mug — plain, no heart; forward of the plant */}
      <g transform="translate(214 112)">
        <ellipse cx="18" cy="42" rx="16" ry="5" fill="#c9b5d4" opacity="0.35" />
        <path
          d="M4 8h28c2.2 0 4 1.8 4 4v20c0 7.2-6 13-14 13s-14-5.8-14-13V12c0-2.2 1.8-4 4-4Z"
          fill="#ffffff"
          stroke="#ad8fbc"
          strokeWidth="2"
        />
        <path
          d="M36 14h7c3.6 0 6.5 2.9 6.5 6.5S46.6 27 43 27h-7"
          stroke="#ad8fbc"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <ellipse cx="18" cy="11" rx="11" ry="3.5" fill="#ede0f3" />
        {/* steam */}
        <path d="M12 2c0 3.5 1.5 4.5 1.5 7" stroke="#c9b5d4" strokeWidth="1.6" strokeLinecap="round" opacity="0.7" />
        <path d="M18 0c0 4 1.5 5 1.5 8.5" stroke="#ad8fbc" strokeWidth="1.6" strokeLinecap="round" opacity="0.75" />
        <path d="M24 2c0 3.5 1 4.5 1 7" stroke="#c9b5d4" strokeWidth="1.6" strokeLinecap="round" opacity="0.65" />
      </g>
    </svg>
  );
}

/** Compact blog/article hero — open book + soft plum pages. */
export function BlogScene({ className = '' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 220 150"
      width="220"
      height="150"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <ellipse cx="112" cy="118" rx="78" ry="16" fill="#e5d8ee" opacity="0.55" />
      <ellipse cx="148" cy="42" rx="46" ry="34" fill="#ede0f3" opacity="0.8" />
      {/* open book */}
      <path
        d="M28 42c22-14 48-18 70-10v78c-24-6-50-2-70 12V42Z"
        fill="#ffffff"
        stroke="#c9b5d4"
        strokeWidth="2"
      />
      <path
        d="M192 42c-22-14-48-18-70-10v78c24-6 50-2 70 12V42Z"
        fill="#F8F5FF"
        stroke="#ad8fbc"
        strokeWidth="2"
      />
      <path d="M98 32v78" stroke="#79558C" strokeWidth="3" strokeLinecap="round" />
      <path d="M44 58h36M44 70h30M44 82h34" stroke="#c9b5d4" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M140 58h36M140 70h28M140 82h32" stroke="#ad8fbc" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
      {/* soft yellow bookmark */}
      <path d="M98 28l8-12 8 12v22l-8-5-8 5V28Z" fill="#F6C945" />
      <circle cx="168" cy="28" r="10" fill="#79558C" opacity="0.9" />
      <path d="M163 28h10M168 23v10" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Trophy hero for Rewards — chrome-yellow cup with teal/mint accents. */
export function TrophyScene({ className = '' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 200 160"
      width="200"
      height="160"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <ellipse cx="100" cy="138" rx="62" ry="12" fill="#D0F0EC" opacity="0.55" />
      <ellipse cx="138" cy="36" rx="40" ry="28" fill="#E0F2F1" opacity="0.75" />
      {/* ribbon accent */}
      <path
        d="M48 98c18-10 36-8 52-2 16-6 34-8 52 2l-8 14c-14-6-28-4-40 2-12-6-26-8-40-2l-16-14Z"
        fill="#40C4B4"
        opacity="0.85"
      />
      {/* cup */}
      <path
        d="M62 28h76c2 28 0 48-14 64H76C62 76 60 56 62 28Z"
        fill="url(#trophyCup)"
        stroke="#C9A02E"
        strokeWidth="1.6"
      />
      <path d="M70 34h60" stroke="#FFF3C4" strokeWidth="3" strokeLinecap="round" opacity="0.9" />
      {/* teal star accent on cup */}
      <path
        d="M100 48l4.2 8.4 9.3 1.4-6.7 6.5 1.6 9.2L100 69.2l-8.4 4.3 1.6-9.2-6.7-6.5 9.3-1.4L100 48Z"
        fill="#0A9C92"
      />
      {/* handles */}
      <path
        d="M62 40c-16 2-22 18-14 30 6 10 16 12 22 10"
        stroke="#E8B83A"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M138 40c16 2 22 18 14 30-6 10-16 12-22 10"
        stroke="#E8B83A"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
      {/* stem + base */}
      <rect x="92" y="92" width="16" height="18" rx="4" fill="#E8B83A" />
      <path d="M74 122h52c2 8-6 14-26 14s-28-6-26-14Z" fill="#C9A02E" />
      <path d="M80 118h40c1 5-4 8-20 8s-21-3-20-8Z" fill="#F6C945" />
      {/* spark */}
      <path d="M148 22l4 8 8 2-7 5 2 8-7-4-7 4 2-8-7-5 8-2 4-8Z" fill="#F6C945" />
      <defs>
        <linearGradient id="trophyCup" x1="62" y1="28" x2="138" y2="92" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFE08A" />
          <stop offset="0.45" stopColor="#F6C945" />
          <stop offset="1" stopColor="#E0A82E" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function ChatBubblesArt({ className = '' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 148 118"
      width="148"
      height="118"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* diagonal spark / motion dashes — like the purple ref */}
      <path d="M14 34l10-6" stroke="#79558C" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M16 42l10-4" stroke="#9470a6" strokeWidth="2.4" strokeLinecap="round" opacity="0.85" />
      <path d="M20 48l8-2" stroke="#59396F" strokeWidth="2.2" strokeLinecap="round" opacity="0.7" />
      <path d="M126 30l10 5" stroke="#79558C" strokeWidth="2.6" strokeLinecap="round" opacity="0.8" />
      <path d="M128 38l9 3" stroke="#9470a6" strokeWidth="2.2" strokeLinecap="round" opacity="0.75" />
      <path d="M130 46l7 2" stroke="#59396F" strokeWidth="2" strokeLinecap="round" opacity="0.65" />

      {/* back bubble — vibrant purple gradient with avatar + message bars */}
      <path
        d="M22 20c0-9.4 8.8-17 19.6-17H92c10.8 0 19.6 7.6 19.6 17v24c0 9.4-8.8 17-19.6 17H56l-14 13v-13h-.4C30.8 61 22 53.4 22 44V20Z"
        fill="url(#bubbleGradA)"
        filter="url(#bubbleShadow)"
      />
      <circle cx="48" cy="34" r="6" fill="#ede0f3" opacity="0.95" />
      <path d="M60 30h28" stroke="#f7f0fa" strokeWidth="4.5" strokeLinecap="round" opacity="0.95" />
      <path d="M60 40h20" stroke="#e8d5f0" strokeWidth="4" strokeLinecap="round" opacity="0.9" />

      {/* front bubble — soft translucent lavender, overlapping */}
      <path
        d="M54 48c0-7.6 6.8-13.8 15.2-13.8H108c8.4 0 15.2 6.2 15.2 13.8v20c0 7.6-6.8 13.8-15.2 13.8H86l-12 11v-11h-4.8C60.8 81.8 54 75.6 54 68V48Z"
        fill="url(#bubbleGradB)"
        stroke="#c9b5d4"
        strokeWidth="1.6"
        opacity="0.96"
      />
      <circle cx="76" cy="60" r="4.5" fill="#ffffff" opacity="0.95" />
      <path d="M86 56h22" stroke="#ffffff" strokeWidth="3.8" strokeLinecap="round" opacity="0.92" />
      <path d="M86 65h16" stroke="#ffffff" strokeWidth="3.4" strokeLinecap="round" opacity="0.85" />

      <defs>
        <linearGradient id="bubbleGradA" x1="22" y1="3" x2="112" y2="74" gradientUnits="userSpaceOnUse">
          <stop stopColor="#ad8fbc" />
          <stop offset="0.45" stopColor="#9470a6" />
          <stop offset="1" stopColor="#59396F" />
        </linearGradient>
        <linearGradient id="bubbleGradB" x1="54" y1="34" x2="124" y2="96" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F8F5FF" stopOpacity="0.92" />
          <stop offset="1" stopColor="#e5d8ee" stopOpacity="0.88" />
        </linearGradient>
        <filter id="bubbleShadow" x="10" y="-4" width="116" height="96" filterUnits="userSpaceOnUse">
          <feDropShadow dx="0" dy="7" stdDeviation="5" floodColor="#59396F" floodOpacity="0.3" />
        </filter>
      </defs>
    </svg>
  );
}

/** Soft Plum Quick Links footer — overlapping 3D purple + yellow speech bubbles. */
export function QuickLinksBubbleArt({ className = '' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 210 148"
      width="210"
      height="148"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* soft cloud / wave base — fully inside viewBox */}
      <ellipse cx="72" cy="126" rx="54" ry="18" fill="url(#qlCloud)" opacity="0.95" />
      <ellipse cx="108" cy="132" rx="40" ry="12" fill="#EADCF7" opacity="0.5" />

      {/* yellow round bubble — behind / peeking bottom-right */}
      <g filter="url(#qlYellowShadow)">
        <ellipse cx="148" cy="108" rx="28" ry="26" fill="url(#qlYellowGrad)" />
        <path
          d="M138 128c4 6 10 12 10 12s2-8 1-14"
          fill="url(#qlYellowGrad)"
        />
        <path
          d="M132 96c7-5 18-6 26-2"
          stroke="#FFF8E1"
          strokeWidth="2.8"
          strokeLinecap="round"
          opacity="0.8"
        />
      </g>

      {/* primary purple bubble — foreground, tilted up-right, typing dots */}
      <g transform="rotate(-11 102 72)" filter="url(#qlPurpleShadow)">
        <path
          d="M42 36c0-13.2 12.6-24 28-24h64c15.4 0 28 10.8 28 24v26c0 13.2-12.6 24-28 24H84l-16 14v-14h-6c-15.4 0-28-10.8-28-24V36Z"
          fill="url(#qlPurpleGrad)"
        />
        <path
          d="M56 44c7-6 20-9 34-7"
          stroke="#F0E6FA"
          strokeWidth="3"
          strokeLinecap="round"
          opacity="0.55"
        />
        {/* typing dots */}
        <circle cx="86" cy="56" r="5" fill="#ffffff" />
        <circle cx="104" cy="56" r="5" fill="#ffffff" opacity="0.95" />
        <circle cx="122" cy="56" r="5" fill="#ffffff" opacity="0.9" />
      </g>

      {/* yellow spark / pop dashes — above right */}
      <g className="ql-bubble-sparks" stroke="#F6C945" strokeLinecap="round">
        <path d="M164 24l13-9" strokeWidth="3.2" />
        <path d="M170 36l15-5" strokeWidth="2.8" opacity="0.92" />
        <path d="M174 48l13-2" strokeWidth="2.4" opacity="0.82" />
      </g>

      <defs>
        <linearGradient id="qlCloud" x1="20" y1="114" x2="130" y2="144" gradientUnits="userSpaceOnUse">
          <stop stopColor="#EADCF7" />
          <stop offset="1" stopColor="#F8F5FF" stopOpacity="0.15" />
        </linearGradient>
        <linearGradient id="qlPurpleGrad" x1="42" y1="12" x2="162" y2="100" gradientUnits="userSpaceOnUse">
          <stop stopColor="#A67BD8" />
          <stop offset="0.42" stopColor="#79558C" />
          <stop offset="1" stopColor="#59396F" />
        </linearGradient>
        <linearGradient id="qlYellowGrad" x1="120" y1="82" x2="176" y2="132" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFE7A8" />
          <stop offset="0.45" stopColor="#F6C945" />
          <stop offset="1" stopColor="#d4a017" />
        </linearGradient>
        <filter id="qlPurpleShadow" x="24" y="0" width="160" height="130" filterUnits="userSpaceOnUse">
          <feDropShadow dx="0" dy="8" stdDeviation="6" floodColor="#59396F" floodOpacity="0.32" />
        </filter>
        <filter id="qlYellowShadow" x="110" y="72" width="80" height="80" filterUnits="userSpaceOnUse">
          <feDropShadow dx="0" dy="5" stdDeviation="4" floodColor="#b89530" floodOpacity="0.28" />
        </filter>
      </defs>
    </svg>
  );
}
