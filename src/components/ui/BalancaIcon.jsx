import { memo } from "react";

const BalancaIcon = memo(({ color, size = 32 }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
    {/* base / pedestal */}
    <rect x="22" y="56" width="20" height="4" rx="2" fill={color} />
    <rect x="30" y="18" width="4" height="40" rx="2" fill={color} />
    {/* pivot */}
    <circle cx="32" cy="16" r="4" fill={color} />
    {/* beam */}
    <rect x="6" y="14" width="52" height="4" rx="2" fill={color} />
    {/* left arm */}
    <line x1="12" y1="18" x2="8" y2="32" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    <line x1="12" y1="18" x2="16" y2="32" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    {/* left pan */}
    <path d="M4 32 Q12 42 20 32" stroke={color} strokeWidth="2.5" fill={color} fillOpacity="0.15" strokeLinecap="round" />
    {/* right arm */}
    <line x1="52" y1="18" x2="48" y2="32" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    <line x1="52" y1="18" x2="56" y2="32" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    {/* right pan */}
    <path d="M44 32 Q52 42 60 32" stroke={color} strokeWidth="2.5" fill={color} fillOpacity="0.15" strokeLinecap="round" />
  </svg>
));

export default BalancaIcon;
