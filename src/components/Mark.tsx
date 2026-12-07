/** ScienceAngler mark: a fish in an observation reticle (same drawing as public/icons/icon.svg). */
export function Mark({ size = 64 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 88 88" aria-hidden="true">
      <rect width="88" height="88" rx="22" fill="#15233F" />
  <circle cx="44" cy="44" r="27" fill="none" stroke="#AFC3E3" strokeWidth="3" />
  <path d="M44 9 V18 M44 70 V79 M9 44 H18 M70 44 H79" stroke="#AFC3E3" strokeWidth="3" strokeLinecap="round" />
  <g transform="translate(44 45) scale(0.6) translate(-45 -42)" fill="#FFFFFF">
    <path d="M12 44 C 16 39, 24 35, 34 34 C 46 33, 58 37, 66 41 L78 33 L75 44 L78 55 L66 47 C 58 51, 46 54, 34 53 C 24 52, 16 49, 12 44 Z" />
    <path d="M29 35 L30.5 27 L33.5 30 L36 25.5 L39 29 L42 26 L44.5 30 L47 36 L29 37 Z M49 34.5 L53 28.5 L61 40 L49 37 Z M44 52.5 L49 58 L55 49 L44 50 Z" />
    <circle cx="21" cy="41.5" r="3.2" fill="#FF7A1F" />
  </g>
    </svg>
  );
}
