import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import BrandLogo from '../components/BrandLogo'
import './LandingPage.css'

const features = [
  {
    icon: 'book',
    title: 'Online learning resources',
    description: 'Find course materials, assignment resources, and study materials made available for your courses.'
  },
  {
    icon: 'courses',
    title: 'Course and class organization',
    description: 'Browse courses by department and level, with course records and access managed for the school.'
  },
  {
    icon: 'assessment',
    title: 'Assignments and assessments',
    description: 'Access assignment resources made available by your school and prepare with past-question papers, approved practice questions, and CBT examinations.'
  },
  {
    icon: 'progress',
    title: 'Results and progress',
    description: 'Review completed examination history and performance insights in one place.'
  },
  {
    icon: 'assistant',
    title: 'AI learning assistance',
    description: 'Use the AI study assistant and learning recommendations to support your study.'
  },
  {
    icon: 'roles',
    title: 'Role-based workspaces',
    description: 'Students, lecturers, and administrators see tools and course access appropriate to their role.'
  }
]

const audiences = [
  {
    title: 'Students',
    description: 'Access course materials, notes, past questions, CBT practice, examination history, and learning insights.'
  },
  {
    title: 'Lecturers',
    description: 'Approved lecturer accounts can be associated with courses, with learning access following assigned courses and permissions.'
  },
  {
    title: 'School administrators',
    description: 'Manage course records, learning materials, practice questions, and other protected platform content.'
  }
]

function FeatureIcon({ name }) {
  const paths = {
    book: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v17H6.5A2.5 2.5 0 0 0 4 22z M4 5.5v14A2.5 2.5 0 0 1 6.5 17H20 M8 7h8 M8 11h7',
    courses: 'M3 7 12 3l9 4-9 4z M5 9v7l7 4 7-4V9 M12 11v9 M8 5l9 4',
    assessment: 'M8 4h8 M9 3h6v3H9z M7 5H5v16h14V5h-2 M8 12l2.5 2.5L16 9',
    progress: 'M4 19V5 M4 19h17 M8 15l4-4 3 2 5-6 M17 7h3v3',
    assistant: 'M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5.6 5.6l2.1 2.1 M16.3 16.3l2.1 2.1 M18.4 5.6l-2.1 2.1 M7.7 16.3l-2.1 2.1 M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
    roles: 'M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20 M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M17 11a3 3 0 1 0 0-6 M16 15h1.5a3.5 3.5 0 0 1 3.5 3.5V20'
  }

  return (
    <svg
      aria-hidden="true"
      className="landing-feature-icon"
      viewBox="0 0 24 24"
      fill="none"
      focusable="false"
    >
      <path
        d={paths[name]}
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export default function LandingPage() {
  const [mobileOpen, setMobileOpen] = useState(false)

  const closeMobileMenu = () => setMobileOpen(false)

  return (
    <div className="public-landing">
      <a className="landing-skip-link" href="#main-content">Skip to content</a>
      <header className="landing-header">
        <div className="landing-container landing-header-inner">
          <a className="landing-brand" href="#home" aria-label="Academy Platform home" onClick={closeMobileMenu}>
            <BrandLogo className="landing-brand-image" alt="" />
          </a>

          <button
            type="button"
            className="landing-menu-toggle"
            aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'}
            aria-expanded={mobileOpen}
            aria-controls="landing-navigation"
            onClick={() => setMobileOpen((open) => !open)}
          >
            <span />
            <span />
            <span />
          </button>

          <nav
            id="landing-navigation"
            className={`landing-nav ${mobileOpen ? 'is-open' : ''}`}
            aria-label="Primary navigation"
          >
            <div className="landing-nav-links">
              <a href="#home" onClick={closeMobileMenu}>Home</a>
              <a href="#features" onClick={closeMobileMenu}>Features</a>
              <a href="#about" onClick={closeMobileMenu}>About</a>
              <a href="#contact" onClick={closeMobileMenu}>Contact</a>
            </div>
            <div className="landing-nav-actions">
              <Link className="landing-login-link" to="/login" onClick={closeMobileMenu}>Log in</Link>
              <Link className="landing-button landing-button--primary landing-button--compact" to="/register" onClick={closeMobileMenu}>
                Get started
              </Link>
            </div>
          </nav>
        </div>
      </header>

      <main id="main-content">
        <section className="landing-hero" id="home" aria-labelledby="landing-title">
          <div className="landing-container landing-hero-grid">
            <div className="landing-hero-copy">
              <p className="landing-eyebrow">Learning, organized</p>
              <h1 id="landing-title">A Smarter Way to Manage Learning and Academic Progress.</h1>
              <p className="landing-hero-description">
                Academy Platform connects students, lecturers, and school administrators through one organized place for courses, learning resources, assessments, and academic progress.
              </p>
              <div className="landing-hero-actions">
                <Link className="landing-button landing-button--primary" to="/register">
                  Get started
                  <span aria-hidden="true">→</span>
                </Link>
                <a className="landing-button landing-button--secondary" href="#features">
                  Explore features
                </a>
              </div>
              <p className="landing-hero-note">Access to learning tools follows your account role and course permissions.</p>
            </div>
            <figure className="landing-hero-art">
              <img
                className="landing-hero-photo"
                src="/assets/yabatech-library.jpg"
                alt="Students gathered outside the YabaTech Library building"
                fetchPriority="high"
              />
              <figcaption className="landing-image-credit">
                YabaTech Library by Abiolakintrunde, via Wikimedia Commons.{' '}
                <a href="https://commons.wikimedia.org/wiki/File:Yabatech_Library.jpg" target="_blank" rel="noreferrer">
                  Source
                </a>
                {' '}· Licensed under{' '}
                <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">
                  CC BY-SA 4.0
                </a>
              </figcaption>
            </figure>
          </div>
        </section>

        <section className="landing-section landing-features" id="features" aria-labelledby="features-title">
          <div className="landing-container">
            <div className="landing-section-heading">
              <p className="landing-eyebrow">One connected platform</p>
              <h2 id="features-title">Tools for the work of learning</h2>
              <p>Keep course resources, exam practice, and learning progress together in a secure, role-based workspace.</p>
            </div>
            <div className="landing-feature-grid">
              {features.map((feature) => (
                <article className="landing-feature-card" key={feature.title}>
                  <span className="landing-feature-icon-wrap">
                    <FeatureIcon name={feature.icon} />
                  </span>
                  <h3>{feature.title}</h3>
                  <p>{feature.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="landing-section landing-audience" id="about" aria-labelledby="audience-title">
          <div className="landing-container">
            <div className="landing-section-heading landing-section-heading--left">
              <p className="landing-eyebrow">Who it is for</p>
              <h2 id="audience-title">A shared space, with the right tools for each role</h2>
            </div>
            <div className="landing-audience-grid">
              {audiences.map((audience, index) => (
                <article className="landing-audience-card" key={audience.title}>
                  <span className="landing-audience-number">0{index + 1}</span>
                  <h3>{audience.title}</h3>
                  <p>{audience.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="landing-section landing-how" aria-labelledby="how-title">
          <div className="landing-container">
            <div className="landing-section-heading">
              <p className="landing-eyebrow">How it works</p>
              <h2 id="how-title">A clear path from sign-in to progress</h2>
            </div>
            <ol className="landing-steps">
              <li>
                <span>1</span>
                <div>
                  <h3>Create an account or sign in</h3>
                  <p>Use your account to enter the platform securely.</p>
                </div>
              </li>
              <li>
                <span>2</span>
                <div>
                  <h3>Open the tools for your role</h3>
                  <p>Find courses and resources available to your account and course assignments.</p>
                </div>
              </li>
              <li>
                <span>3</span>
                <div>
                  <h3>Study, practice, and review</h3>
                  <p>Use learning materials and exam practice, then review your available progress insights.</p>
                </div>
              </li>
            </ol>
          </div>
        </section>

        <section className="landing-cta" id="contact" aria-labelledby="cta-title">
          <div className="landing-container landing-cta-inner">
            <div>
              <p className="landing-eyebrow landing-eyebrow--light">Ready when you are</p>
              <h2 id="cta-title">Bring your learning tools into one place.</h2>
              <p>Create an account to get started, or sign in to continue.</p>
            </div>
            <div className="landing-cta-actions">
              <Link className="landing-button landing-button--light" to="/register">Get started</Link>
              <Link className="landing-cta-login" to="/login">Log in</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-container landing-footer-main">
          <div>
            <a className="landing-brand landing-brand--footer" href="#home" aria-label="Academy Platform home">
              <BrandLogo className="landing-brand-image" alt="" />
            </a>
            <p className="landing-footer-note">A shared platform for organized learning and academic progress.</p>
          </div>
          <nav className="landing-footer-nav" aria-label="Footer navigation">
            <a href="#home">Home</a>
            <a href="#features">Features</a>
            <a href="#about">About</a>
            <a href="#contact">Contact</a>
            <Link to="/login">Log in</Link>
            <Link to="/register">Register</Link>
          </nav>
        </div>
        <div className="landing-container landing-footer-bottom">
          <span>© {new Date().getFullYear()} Academy Platform</span>
          <span>For account or course-access support, contact your school administrator.</span>
        </div>
      </footer>
    </div>
  )
}
