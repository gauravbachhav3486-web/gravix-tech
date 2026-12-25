type GravixLogoProps = {
  variant: 'dark' | 'light'
  size?: 'sm' | 'md' | 'lg'
  width?: number
  height?: number
}

const GravixLogo = ({ variant, size = 'md', width, height }: GravixLogoProps) => {
  const baseSize = size === 'sm' ? 20 : size === 'md' ? 32 : 48
  const renderWidth = width ?? baseSize
  const renderHeight = height ?? baseSize
  const squareColor = variant === 'dark' ? '#16A6A1' : '#142D4E'
  const pulseColor = variant === 'dark' ? '#142D4E' : '#16A6A1'

  return (
    <svg width={renderWidth} height={renderHeight} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill={squareColor} />
      <path d="M13 6h6v7h7v6h-7v7h-6v-7H6v-6h7V6z" fill="#FFFFFF" />
      <path
        d="M4 16h5l2.2-4.4L15.5 20l2.4-4H28"
        stroke={pulseColor}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  )
}

export default GravixLogo