import { useId } from 'react';

interface KnitBannerProps {
  dark?: boolean;
}

export function KnitBanner({ dark = false }: KnitBannerProps) {
  const patternId = useId();
  const bgFill = dark ? '#093221' : '#0F4A31';

  return (
    <svg
      width="100%"
      height="40"
      aria-hidden="true"
      className="block shrink-0"
    >
      <defs>
        <pattern id={patternId} width="20" height="40" patternUnits="userSpaceOnUse">
          <rect width="20" height="40" fill={bgFill} />
          <path
            d="M0 14 L10 4 L20 14 M0 26 L10 36 L20 26"
            stroke="#C62828"
            strokeWidth="4"
            fill="none"
          />
          <circle cx="10" cy="20" r="2.5" fill="#F6ECDC" />
        </pattern>
      </defs>
      <rect width="100%" height="40" fill={`url(#${patternId})`} />
    </svg>
  );
}
