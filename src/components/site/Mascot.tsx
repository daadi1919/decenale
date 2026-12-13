/** Mascotte « M. Décennale » reprise de la maquette (illustration vectorielle originale). */

function Head() {
  return (
    <g>
      <circle cx="73" cy="102" r="10" fill="#f6c7a0" />
      <circle cx="167" cy="102" r="10" fill="#f6c7a0" />
      <circle cx="73" cy="102" r="4" fill="#eaae83" />
      <circle cx="167" cy="102" r="4" fill="#eaae83" />
      <path d="M75 86q0 62 45 62t45-62q0-30-45-30T75 86z" fill="#f6c7a0" />
      <path d="M76 82q2 14 6 20 2-12 9-19zM164 82q-2 14-6 20-2-12-9-19z" fill="#6b4330" />
      <path d="M91 88q8-7 17-1M132 87q9-6 17 1" fill="none" stroke="#6b4330" strokeWidth="4.5" strokeLinecap="round" />
      <ellipse cx="101" cy="102" rx="6.5" ry="8.5" fill="#14335c" />
      <ellipse cx="139" cy="102" rx="6.5" ry="8.5" fill="#14335c" />
      <circle cx="103.5" cy="98.5" r="2.6" fill="#fff" />
      <circle cx="141.5" cy="98.5" r="2.6" fill="#fff" />
      <ellipse cx="89" cy="118" rx="9" ry="5.5" fill="#ff9d8a" opacity=".55" />
      <ellipse cx="151" cy="118" rx="9" ry="5.5" fill="#ff9d8a" opacity=".55" />
      <path d="M115 112q5 5 10 0" fill="none" stroke="#eaae83" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M101 122q19 5 38 0-3 19-19 19t-19-19z" fill="#7d2f33" />
      <path d="M103 123q17 4 34 0l-1.5 5q-15.5 3.5-31 0z" fill="#fff" />
      <path d="M109 137q11-9 22 0-11 8-22 0z" fill="#ef7d78" />
      <path d="M68 76q2-56 52-56t52 56z" fill="#2f86eb" />
      <path d="M108 21q12-6 24 0l4 53h-32z" fill="#1e6cc9" />
      <path d="M84 58q4-20 18-28" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" opacity=".55" />
      <rect x="59" y="70" width="122" height="13" rx="6.5" fill="#1e6cc9" />
    </g>
  );
}

export function MascotFace({ size = 46, id = 'mascot-clip' }: { size?: number; id?: string }) {
  return (
    <svg width={size} height={size} viewBox="52 14 136 136" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id={id}>
          <circle cx="120" cy="82" r="68" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <rect x="52" y="14" width="136" height="136" fill="#d9ecff" />
        <Head />
      </g>
    </svg>
  );
}

export function MascotBody({ className, width = 210 }: { className?: string; width?: number }) {
  return (
    <svg className={className} width={width} height={Math.round((width * 290) / 240)} viewBox="0 0 240 290" aria-hidden="true" focusable="false">
      <ellipse cx="120" cy="278" rx="78" ry="9" fill="#14335c" opacity=".12" />
      <path d="M84 166Q48 160 42 122" fill="none" stroke="#cfe6ff" strokeWidth="23" strokeLinecap="round" />
      <g transform="translate(40 108) rotate(-14)">
        <circle r="15" fill="#f6c7a0" />
        <path d="M-10-7l-4-13M-2-12l-1-15M7-11l3-13M13-2l9-7" stroke="#f6c7a0" strokeWidth="7.5" strokeLinecap="round" />
      </g>
      <path d="M92 232v24M148 232v24" stroke="#2457a6" strokeWidth="31" strokeLinecap="round" />
      <path d="M75 268q0-12 17-12t18 12v7H75zM130 268q1-12 18-12t17 12v7h-35z" fill="#8a5a3b" />
      <path d="M75 275h35v4H75zM130 275h35v4h-35z" fill="#5b3a27" />
      <path d="M82 162q38-24 76 0l4 52H78z" fill="#cfe6ff" />
      <path d="M104 150l16 14 16-14-6-6h-20z" fill="#b3d6fb" />
      <path d="M90 154l12-5 6 33h24l6-33 12 5-4 34 14 8v32q0 14-18 14h-12l-10-14-10 14H92q-18 0-18-14v-32l14-8z" fill="#2457a6" />
      <path d="M101 190h38v24q-19 12-38 0z" fill="#1b4485" />
      <path d="M110 211v-13l10 9 10-9v13" fill="none" stroke="#fff" strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="100" cy="181" r="5" fill="#fff" />
      <circle cx="140" cy="181" r="5" fill="#fff" />
      <path d="M156 166q34 8 32 40" fill="none" stroke="#cfe6ff" strokeWidth="23" strokeLinecap="round" />
      <g transform="translate(192 196) rotate(8)">
        <rect x="-24" y="-34" width="52" height="66" rx="6" fill="#fff" stroke="#14335c" strokeWidth="3" />
        <path d="M-13-20h30M-13-10h22" stroke="#aebfd6" strokeWidth="4" strokeLinecap="round" />
        <circle cx="2" cy="12" r="13" fill="#23a46b" />
        <path d="M-4 12l4.5 4.5L9 8" fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <circle cx="177" cy="208" r="12" fill="#f6c7a0" />
      <Head />
    </svg>
  );
}
