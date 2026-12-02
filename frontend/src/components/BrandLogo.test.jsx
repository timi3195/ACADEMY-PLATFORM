// @vitest-environment jsdom

import React from 'react'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import BrandLogo from './BrandLogo'

describe('BrandLogo', () => {
  it('uses the full Academy Platform logo by default', () => {
    render(<BrandLogo />)

    const logo = screen.getByRole('img', { name: 'Academy Platform' })
    expect(logo.getAttribute('src')).toBe('/assets/academy-platform-logo.svg')
  })

  it('supports the compact icon-only asset', () => {
    render(<BrandLogo iconOnly alt="Academy Platform icon" />)

    const logo = screen.getByRole('img', { name: 'Academy Platform icon' })
    expect(logo.getAttribute('src')).toBe('/assets/academy-platform-icon.svg')
  })
})
