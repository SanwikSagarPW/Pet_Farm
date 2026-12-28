/** The game's title sign. Drawn as SVG so the thick outlines stay sharp at every size. */
export function Logo({ className = '' }: { className?: string }) {
  const word = { fontFamily: 'var(--font-display)', fontWeight: 900, textAnchor: 'middle' as const };
  const words = (props: React.SVGProps<SVGGElement>) => (
    <g {...props} style={word} fontSize="74">
      <text x="136" y="80" transform="rotate(-4 136 80)">Feed</text>
      <text x="176" y="146" transform="rotate(-4 176 146)">Learn</text>
    </g>
  );
  return (
    <h1 className={className}>
      <span className="sr-only">Feed &amp; Learn</span>
      <svg viewBox="0 0 340 196" className="h-full w-full" aria-hidden>
        <defs>
          <linearGradient id="logo-gold" x2="0" y2="1">
            <stop offset=".1" stopColor="#fff1b0" />
            <stop offset=".55" stopColor="#ffd050" />
            <stop offset="1" stopColor="#ff9d2e" />
          </linearGradient>
        </defs>
        <ellipse cx="170" cy="102" rx="158" ry="40" transform="rotate(-17 170 102)" fill="none" stroke="#ffe3a0" strokeWidth="5" />
        {words({ stroke: '#8f86d8', strokeWidth: 38, strokeLinejoin: 'round' })}
        {words({ stroke: '#2b2358', strokeWidth: 30, strokeLinejoin: 'round', fill: '#2b2358' })}
        <g transform="translate(262 62) rotate(12)">
          <Paw stroke="#8f86d8" strokeWidth="26" />
          <Paw stroke="#2b2358" strokeWidth="18" />
          <Paw fill="#ffb93a" />
        </g>
        {words({ stroke: '#a4531a', strokeWidth: 6, strokeLinejoin: 'round', transform: 'translate(0 3)' })}
        {words({ fill: 'url(#logo-gold)' })}
        <rect x="76" y="162" width="190" height="30" rx="15" fill="#2b2358" stroke="#8f86d8" strokeWidth="3" />
        <text x="171" y="183" fill="#fff" fontSize="17" style={{ ...word, fontWeight: 800 }}>Feed • Care • Play</text>
      </svg>
    </h1>
  );
}

function Paw(props: React.SVGProps<SVGGElement>) {
  return (
    <g fill="none" strokeLinejoin="round" {...props}>
      <path d="M0 -2C12 -2 24 14 20 23C16 31 7 26 0 26S-16 31 -20 23C-24 14 -12 -2 0 -2Z" />
      <ellipse cx="-23" cy="-5" rx="7" ry="10" transform="rotate(-24 -23 -5)" />
      <ellipse cx="-9" cy="-19" rx="7.5" ry="11" transform="rotate(-8 -9 -19)" />
      <ellipse cx="9" cy="-19" rx="7.5" ry="11" transform="rotate(8 9 -19)" />
      <ellipse cx="23" cy="-5" rx="7" ry="10" transform="rotate(24 23 -5)" />
    </g>
  );
}
