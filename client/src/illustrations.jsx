/** Royalty-safe inline SVG illustrations for home hero + Mine empty state. */

export function DeskScene({ className = '' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 280 180"
      width="280"
      height="180"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* soft backdrop blob */}
      <ellipse cx="168" cy="118" rx="98" ry="48" fill="#ddd6fe" opacity="0.55" />
      <ellipse cx="210" cy="56" rx="52" ry="36" fill="#ede9fe" opacity="0.7" />

      {/* desk surface */}
      <path
        d="M18 138c24-10 62-16 122-16s98 6 122 16v10c-24 8-62 14-122 14S42 156 18 148v-10Z"
        fill="#c4b5fd"
        opacity="0.45"
      />
      <path
        d="M28 136c22-8 56-13 112-13s90 5 112 13v6c-22 7-56 12-112 12S50 149 28 142v-6Z"
        fill="#f5f3ff"
      />

      {/* books stack */}
      <g transform="translate(28 92)">
        <rect x="0" y="28" width="58" height="12" rx="3" fill="#6d28d9" />
        <rect x="4" y="16" width="54" height="12" rx="3" fill="#a78bfa" />
        <rect x="8" y="4" width="50" height="12" rx="3" fill="#fbbf24" />
        <rect x="12" y="7" width="18" height="2.5" rx="1" fill="#fef3c7" opacity="0.8" />
        <rect x="12" y="19" width="14" height="2.5" rx="1" fill="#ede9fe" opacity="0.85" />
        <rect x="8" y="31" width="16" height="2.5" rx="1" fill="#ddd6fe" opacity="0.7" />
      </g>

      {/* laptop */}
      <g transform="translate(88 48)">
        {/* screen back */}
        <rect x="18" y="0" width="108" height="72" rx="8" fill="#4c1d95" />
        <rect x="24" y="6" width="96" height="58" rx="4" fill="#efe8ff" />
        {/* soft UI on screen */}
        <rect x="32" y="16" width="42" height="6" rx="3" fill="#c4b5fd" />
        <rect x="32" y="28" width="64" height="4" rx="2" fill="#ddd6fe" />
        <rect x="32" y="36" width="52" height="4" rx="2" fill="#ddd6fe" />
        <rect x="32" y="44" width="36" height="4" rx="2" fill="#e9d5ff" />
        <circle cx="104" cy="20" r="8" fill="#ddd6fe" />
        <circle cx="104" cy="20" r="4.5" fill="#a78bfa" />
        {/* base / keyboard deck */}
        <path
          d="M0 74h144c2.5 0 4 2.2 3.2 4.4L143 90H5L.8 78.4C0 76.2 1.5 74 4 74Z"
          fill="#5b21b6"
        />
        <rect x="48" y="80" width="48" height="3" rx="1.5" fill="#7c3aed" opacity="0.7" />
      </g>

      {/* plant */}
      <g transform="translate(208 58)">
        <ellipse cx="22" cy="62" rx="18" ry="7" fill="#c4b5fd" opacity="0.5" />
        <path d="M10 48h24l-3 18H13l-3-18Z" fill="#a78bfa" />
        <path d="M12 48h20l-1.5 8H13.5L12 48Z" fill="#c4b5fd" />
        <path
          d="M22 48c-2-14 8-22 8-22s8 10 2 22"
          fill="#4ade80"
        />
        <path
          d="M22 48c2-16-10-24-10-24s-6 12 2 24"
          fill="#22c55e"
        />
        <path
          d="M22 46c-6-10 0-22 0-22s10 8 6 22"
          fill="#86efac"
        />
      </g>

      {/* coffee mug */}
      <g transform="translate(214 108)">
        <path
          d="M8 8h28c2 0 4 2 4 4v22c0 8-7 14-16 14s-16-6-16-14V12c0-2 2-4 4-4Z"
          fill="#f5f3ff"
          stroke="#8b5cf6"
          strokeWidth="2.2"
        />
        <path
          d="M40 16h8c4 0 7 3 7 7s-3 7-7 7h-8"
          stroke="#8b5cf6"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <ellipse cx="22" cy="12" rx="12" ry="4" fill="#ddd6fe" />
        <path d="M16 0c0 4 2 5 2 8" stroke="#a78bfa" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        <path d="M22 -2c0 5 2 6 2 10" stroke="#c4b5fd" strokeWidth="1.8" strokeLinecap="round" opacity="0.75" />
        <path d="M28 0c0 4 1.5 5 1.5 8" stroke="#a78bfa" strokeWidth="1.8" strokeLinecap="round" opacity="0.65" />
        {/* heart accent on mug */}
        <path
          d="M22 28c-3.2-2.6-8-1-8 3.2 0 4.2 8 8.8 8 8.8s8-4.6 8-8.8c0-4.2-4.8-5.8-8-3.2Z"
          fill="#f0abfc"
          opacity="0.85"
        />
      </g>
    </svg>
  );
}

export function ChatBubblesArt({ className = '' }) {
  return (
    <svg
      className={className}
      viewBox="0 0 140 110"
      width="140"
      height="110"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* spark / dash accents */}
      <path d="M18 28h10" stroke="#c026d3" strokeWidth="3" strokeLinecap="round" opacity="0.85" />
      <path d="M22 22v10" stroke="#c026d3" strokeWidth="3" strokeLinecap="round" opacity="0.85" />
      <path d="M118 24h12" stroke="#a21caf" strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
      <path d="M124 18v12" stroke="#a21caf" strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
      <path d="M28 78l8 4" stroke="#d946ef" strokeWidth="2.5" strokeLinecap="round" opacity="0.65" />
      <path d="M112 72l7-5" stroke="#c026d3" strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
      <circle cx="42" cy="18" r="2.5" fill="#e879f9" opacity="0.8" />
      <circle cx="108" cy="88" r="2.2" fill="#d946ef" opacity="0.7" />

      {/* back bubble — deep purple */}
      <path
        d="M28 22c0-8.8 8.3-16 18.5-16H86c10.2 0 18.5 7.2 18.5 16v22c0 8.8-8.3 16-18.5 16H58l-14 12v-12H46.5C36.3 60 28 52.8 28 44V22Z"
        fill="url(#bubbleGradA)"
        filter="url(#bubbleShadow)"
      />
      <circle cx="52" cy="36" r="3.2" fill="#ede9fe" opacity="0.95" />
      <circle cx="66" cy="36" r="3.2" fill="#ede9fe" opacity="0.95" />
      <circle cx="80" cy="36" r="3.2" fill="#ede9fe" opacity="0.95" />

      {/* front bubble — soft lavender */}
      <path
        d="M48 48c0-7.2 6.5-13 14.5-13H98c8 0 14.5 5.8 14.5 13v18c0 7.2-6.5 13-14.5 13H78l-11 10v-10h-4.5C54.5 79 48 73.2 48 66V48Z"
        fill="url(#bubbleGradB)"
        stroke="#c4b5fd"
        strokeWidth="1.5"
      />
      <circle cx="70" cy="58" r="2.6" fill="#7c3aed" opacity="0.75" />
      <circle cx="81" cy="58" r="2.6" fill="#7c3aed" opacity="0.75" />
      <circle cx="92" cy="58" r="2.6" fill="#7c3aed" opacity="0.75" />

      <defs>
        <linearGradient id="bubbleGradA" x1="28" y1="6" x2="104" y2="72" gradientUnits="userSpaceOnUse">
          <stop stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#6d28d9" />
        </linearGradient>
        <linearGradient id="bubbleGradB" x1="48" y1="35" x2="112" y2="92" gradientUnits="userSpaceOnUse">
          <stop stopColor="#f5f3ff" />
          <stop offset="1" stopColor="#ddd6fe" />
        </linearGradient>
        <filter id="bubbleShadow" x="16" y="0" width="100" height="84" filterUnits="userSpaceOnUse">
          <feDropShadow dx="0" dy="6" stdDeviation="4" floodColor="#6d28d9" floodOpacity="0.28" />
        </filter>
      </defs>
    </svg>
  );
}
