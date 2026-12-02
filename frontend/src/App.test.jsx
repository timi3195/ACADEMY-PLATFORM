// @vitest-environment jsdom

import React from 'react'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, useLocation } from 'react-router-dom'

vi.mock('./components/PDFViewer', () => ({ default: () => null }))
const mocks = vi.hoisted(() => ({ useAuth: vi.fn() }))
vi.mock('./utils/auth', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: mocks.useAuth
}))
vi.mock('./layouts/MainLayout', () => ({ default: ({ children }) => children }))
vi.mock('./pages/Dashboard', () => ({ default: () => 'STUDENT DASHBOARD' }))
vi.mock('./pages/AdminPanel', () => ({ default: () => 'ADMIN DASHBOARD' }))

import App, { getDashboardPathForUser } from './App'

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="current-path">{location.pathname}</output>
}

function renderApp(initialPath, user = null) {
  mocks.useAuth.mockReturnValue({
    user,
    loading: false,
    isAuthenticated: Boolean(user),
    login: vi.fn(),
    API_BASE: ''
  })

  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <App />
      <LocationProbe />
    </MemoryRouter>
  )
}

function getAppRoutes() {
  const appChildren = React.Children.toArray(App().props.children)
  const routesElement = appChildren.find((child) => child.type === Routes)
  return React.Children.toArray(routesElement.props.children)
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

describe('admin route access', () => {
  it('keeps the admin dashboard and existing content route behind AdminOnly', () => {
    const routes = getAppRoutes()

    for (const path of ['/admin', '/admin/content', '/admin/questions', '/admin/questions/:questionId/edit']) {
      const route = routes.find((candidate) => candidate.props.path === path)
      expect(route).toBeDefined()
      expect(route.props.element.type.name).toBe('AdminOnly')
    }

    expect(routes.some((route) => route.props.path?.startsWith('/lecturer'))).toBe(false)
  })

  it('keeps the student dashboard protected at its explicit route', () => {
    const routes = getAppRoutes()
    const dashboardRoute = routes.find((candidate) => candidate.props.path === '/dashboard')

    expect(dashboardRoute.props.element.type.name).toBe('Protected')
  })
})

describe('public home and role redirects', () => {
  it('shows the public landing page at / for unauthenticated visitors', async () => {
    renderApp('/')

    expect(await screen.findByRole('heading', {
      name: 'A Smarter Way to Manage Learning and Academic Progress.'
    })).not.toBeNull()
    expect(screen.getByTestId('current-path').textContent).toBe('/')
  })

  it.each([
    [{ role: 'student' }, '/dashboard', 'STUDENT DASHBOARD'],
    [{ role: 'lecturer' }, '/dashboard', 'STUDENT DASHBOARD'],
    [{ role: 'admin' }, '/admin', 'ADMIN DASHBOARD']
  ])('routes authenticated %s users to their existing home', async (user, path, dashboardLabel) => {
    renderApp('/', user)

    await waitFor(() => {
      expect(screen.getByTestId('current-path').textContent).toBe(path)
    })
    expect(screen.getByText(dashboardLabel)).not.toBeNull()
    expect(getDashboardPathForUser(user)).toBe(path)
  })

  it('redirects unauthenticated visitors away from the protected dashboard', async () => {
    renderApp('/dashboard')

    await waitFor(() => {
      expect(screen.getByTestId('current-path').textContent).toBe('/login')
    })
    expect(screen.queryByText('STUDENT DASHBOARD')).toBeNull()
  })

  it('preserves the public login route', async () => {
    renderApp('/login')

    expect(await screen.findByRole('heading', { name: 'Welcome back' })).not.toBeNull()
  })
})

describe('landing page navigation', () => {
  it('presents the advertised features, audiences, steps, and account actions', async () => {
    renderApp('/')

    expect(await screen.findByRole('heading', { name: 'Tools for the work of learning' })).not.toBeNull()
    expect(screen.getByRole('heading', { name: 'Assignments and assessments' })).not.toBeNull()
    expect(screen.getByRole('heading', { name: 'Students' })).not.toBeNull()
    expect(screen.getByRole('heading', { name: 'Lecturers' })).not.toBeNull()
    expect(screen.getByRole('heading', { name: 'School administrators' })).not.toBeNull()
    expect(screen.getByRole('heading', { name: 'Create an account or sign in' })).not.toBeNull()
    expect(screen.getByRole('img', { name: 'Students gathered outside the YabaTech Library building' }).getAttribute('src'))
      .toBe('/assets/yabatech-library.jpg')
    expect(screen.getByRole('link', { name: 'Source' }).getAttribute('href'))
      .toBe('https://commons.wikimedia.org/wiki/File:Yabatech_Library.jpg')
    expect(screen.getByRole('link', { name: 'CC BY-SA 4.0' }).getAttribute('href'))
      .toBe('https://creativecommons.org/licenses/by-sa/4.0/')
    expect(screen.getAllByRole('link', { name: 'Get started' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('navigation', { name: 'Footer navigation' }).textContent).toContain('Home')
  })

  it('opens and closes the mobile navigation accessibly', async () => {
    renderApp('/')

    const menuButton = await screen.findByRole('button', { name: 'Open navigation' })
    const navigation = screen.getByRole('navigation', { name: 'Primary navigation' })

    expect(menuButton.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(menuButton)
    expect(screen.getByRole('button', { name: 'Close navigation' }).getAttribute('aria-expanded')).toBe('true')
    expect(navigation.classList.contains('is-open')).toBe(true)

    fireEvent.click(within(navigation).getByRole('link', { name: 'Features' }))
    expect(screen.getByRole('button', { name: 'Open navigation' }).getAttribute('aria-expanded')).toBe('false')
    expect(navigation.classList.contains('is-open')).toBe(false)
  })
})
