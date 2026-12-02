import React from 'react'

export default function BrandLogo({ iconOnly = false, alt = 'Academy Platform', className = '' }) {
  return (
    <img
      className={className}
      src={iconOnly ? '/assets/academy-platform-icon.svg' : '/assets/academy-platform-logo.svg'}
      alt={alt}
      width={iconOnly ? 64 : 360}
      height={iconOnly ? 64 : 72}
    />
  )
}
