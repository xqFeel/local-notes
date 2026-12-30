import brandLogoUrl from '../assets/brand-logo.svg'

export interface BrandLogoProps {
  size?: number
}

/** Five bamboo-slip brand mark, shared by the sidebar and dashboard. */
export function BrandLogo({ size = 24 }: BrandLogoProps) {
  return (
    <img
      src={brandLogoUrl}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      style={{
        display: 'block',
        width: size,
        height: size,
        objectFit: 'contain',
        userSelect: 'none',
      }}
    />
  )
}
