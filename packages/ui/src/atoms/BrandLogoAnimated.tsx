import { useId } from 'react'
import type { SVGProps } from 'react'

export interface BrandLogoAnimatedProps extends Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> {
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

const TIMING = {
  keyTimes: '0;0.143;0.5;0.643;1',
  keySplines: '0 0 1 1;0.22 1 0.36 1;0 0 1 1;0.45 0 0.25 1',
  dur: '7s',
  repeatCount: 'indefinite',
  calcMode: 'spline',
} as const

/**
 * Animated bamboo-slip brand mark: stays rolled on the left, unrolls over
 * 2.5s, holds, then rolls back. Used on loading states.
 */
export function BrandLogoAnimated({ size = 24, ...props }: BrandLogoAnimatedProps) {
  const uid = useId().replace(/:/g, '')
  const flow = `${uid}-flow`
  const glow = `${uid}-glow`
  const clip = `${uid}-clip`

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      {...props}
    >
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
        <clipPath id={clip}>
          <rect x="13" y="9" width="0" height="46">
            <animate attributeName="width" values="0;0;38;38;0" {...TIMING} />
          </rect>
        </clipPath>
      </defs>

      <g clipPath={`url(#${clip})`} stroke={`url(#${flow})`} strokeLinecap="round" fill="none">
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
      </g>

      <g stroke={`url(#${flow})`} strokeWidth="1.15" strokeLinecap="round" fill="none">
        <rect x="6" y="13" width="14" height="40" rx="3.5" filter={`url(#${glow})`}>
          <animate attributeName="x" values="6;6;10.7;10.7;6" {...TIMING} />
          <animate attributeName="width" values="14;14;4.6;4.6;14" {...TIMING} />
          <animate attributeName="rx" values="3.5;3.5;2.3;2.3;3.5" {...TIMING} />
        </rect>
        <g strokeWidth="0.7" strokeOpacity="0.85">
          <animate
            attributeName="opacity"
            values="1;1;0;0;1"
            keyTimes="0;0.143;0.45;0.643;1"
            calcMode="spline"
            keySplines="0 0 1 1;0.4 0 0.6 1;0 0 1 1;0.4 0 0.6 1"
            dur="7s"
            repeatCount="indefinite"
          />
          <line x1="8.5" y1="13" x2="8.5" y2="53">
            <animateTransform
              attributeName="transform"
              type="translate"
              values="0 0;0 0;3.9 0;3.9 0;0 0"
              keyTimes="0;0.143;0.45;0.643;1"
              calcMode="spline"
              keySplines="0 0 1 1;0.4 0 0.6 1;0 0 1 1;0.4 0 0.6 1"
              dur="7s"
              repeatCount="indefinite"
            />
          </line>
          <line x1="17.5" y1="13" x2="17.5" y2="53">
            <animateTransform
              attributeName="transform"
              type="translate"
              values="0 0;0 0;-3.9 0;-3.9 0;0 0"
              keyTimes="0;0.143;0.45;0.643;1"
              calcMode="spline"
              keySplines="0 0 1 1;0.4 0 0.6 1;0 0 1 1;0.4 0 0.6 1"
              dur="7s"
              repeatCount="indefinite"
            />
          </line>
        </g>
        <line x1="13" y1="13" x2="13" y2="53" strokeWidth="0.75" strokeOpacity="0.6" />
        <g stroke="#4a4640" strokeOpacity="0.85" strokeWidth="0.9">
          <line x1="6" y1="22.5" x2="20" y2="22.5">
            <animate attributeName="x1" values="6;6;10.7;10.7;6" {...TIMING} />
            <animate attributeName="x2" values="20;20;15.3;15.3;20" {...TIMING} />
          </line>
          <line x1="6" y1="43.5" x2="20" y2="43.5">
            <animate attributeName="x1" values="6;6;10.7;10.7;6" {...TIMING} />
            <animate attributeName="x2" values="20;20;15.3;15.3;20" {...TIMING} />
          </line>
        </g>
        <g stroke="#4a4640" strokeOpacity="0.85" strokeWidth="0.9">
          <animateTransform
            attributeName="transform"
            type="translate"
            values="0 0;0 0;38 0;38 0;0 0"
            {...TIMING}
          />
          <animate
            attributeName="opacity"
            values="0;0;1;1;0;0"
            keyTimes="0;0.4;0.5;0.65;0.8;1"
            calcMode="spline"
            keySplines="0 0 1 1;0.4 0 0.6 1;0 0 1 1;0.4 0 0.6 1;0 0 1 1"
            dur="7s"
            repeatCount="indefinite"
          />
          <path d="M13 22.5C14.9 22.6 16.7 23.2 18.1 24.3" />
          <path d="M13 43.5C14.9 43.7 16.7 44.4 18.1 45.6" />
        </g>
      </g>
    </svg>
  )
}
