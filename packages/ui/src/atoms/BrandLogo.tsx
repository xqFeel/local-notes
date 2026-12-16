import { useId } from 'react'

export interface BrandLogoProps {
  size?: number
}

const SLIPS = [13, 21, 29, 37, 45]
const INK_Y = [24.6, 29.6, 34.6, 39.6]
const TEXTS = [
  [3.2, 2.4, 3.0, 0.7],
  [2.6, 3.4, 0.7, 3.0],
  [3.4, 2.2, 3.2, 2.6],
  [0.7, 3.0, 2.4, 3.2],
  [2.4, 3.2, 3.4, 0.7],
]

/** Bamboo-slip brand mark, used as an atom in the sidebar and dashboard. */
export function BrandLogo({ size = 24 }: BrandLogoProps) {
  const uid = useId().replace(/:/g, '')
  const flow = `${uid}-flow`
  const glow = `${uid}-glow`

  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={flow} x1="13" y1="13" x2="51" y2="53" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#dcc08a" />
          <stop offset="0.34" stopColor="#c9a063" />
          <stop offset="0.68" stopColor="#b2823f" />
          <stop offset="1" stopColor="#9c6f3c" />
        </linearGradient>
        <filter id={glow} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="0.7" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <g stroke={`url(#${flow})`} strokeLinecap="round" fill="none">
        {SLIPS.map((x, i) => (
          <g key={x}>
            <rect x={x} y="15" width="6" height="36" rx="1.4" strokeWidth="1.05" />
            {INK_Y.map((y, j) => (
              <line
                key={j}
                x1={x + 3 - TEXTS[i][j] / 2}
                y1={y}
                x2={x + 3 + TEXTS[i][j] / 2}
                y2={y}
                strokeWidth="0.6"
                strokeOpacity="0.72"
              />
            ))}
          </g>
        ))}

        <g stroke="#4a4640" strokeOpacity="0.85">
          <line x1="11.8" y1="22.5" x2="52.2" y2="22.5" strokeWidth="0.9" />
          <line x1="11.8" y1="43.5" x2="52.2" y2="43.5" strokeWidth="0.9" />
        </g>

        <rect
          x="10.7"
          y="13"
          width="4.6"
          height="40"
          rx="2.3"
          strokeWidth="1.15"
          filter={`url(#${glow})`}
        />
        <line x1="13" y1="13" x2="13" y2="53" strokeWidth="0.75" strokeOpacity="0.6" />
      </g>

      <g stroke="#4a4640" strokeOpacity="0.85" strokeWidth="0.9" strokeLinecap="round">
        <path d="M51 22.5C52.9 22.6 54.7 23.2 56.1 24.3" />
        <path d="M51 43.5C52.9 43.7 54.7 44.4 56.1 45.6" />
      </g>
    </svg>
  )
}
