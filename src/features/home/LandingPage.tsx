import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Icon, type IconName } from '../../components/Icon'
import { Fold } from '../../components/Fold'
import { LanguageSwitch } from '../../components/LanguageSwitch'
import { Arrow } from '../../components/Arrow'
import { useAuth } from '../../lib/auth'

/**
 * THE FRONT DOOR, FOR SOMEBODY WHO HAS NEVER SAT AT THE TABLE.
 *
 * A link shared in a group chat used to land on a sign-in form: the one screen
 * that says nothing about what the app is, asking for an account before giving
 * a reason to make one. This page gives the reason first — what the evening is,
 * what it looks like, a dinner to play without an account — and keeps the way
 * in one tap away at the top.
 *
 * WEB ONLY. The installed app (Play Store, home-screen PWA) still opens on the
 * sign-in or straight on your dinners: somebody who installed it already knows
 * what it is. App.tsx decides; this page is also always reachable at /about.
 *
 * The slides are the store screenshots, shrunk (public/home/): the same pictures
 * Google Play shows, so the two front doors describe the same app.
 */
const SLIDES = [
  '01-tutorial',
  '02-dinerpage',
  '03-recipe',
  '04-question-chat',
  '05-voting',
  '06-result',
  '07-recipe-book',
] as const

const STEPS: { icon: IconName; key: string }[] = [
  { icon: 'chefs', key: 'invite' },
  { icon: 'myRecipe', key: 'write' },
  { icon: 'received', key: 'cook' },
  { icon: 'winner', key: 'reveal' },
]

interface QA {
  q: string
  a: string[]
}

function Slides() {
  const { t } = useTranslation()
  const track = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(0)
  // Where the strip really is: on a wide screen several slides show at once,
  // so the arrows stop at the ends of the scroll, not at the last number.
  const [edge, setEdge] = useState({ start: true, end: false })

  // The dots follow the swipe rather than drive it: the track is an ordinary
  // scroll container with snap points, so a finger, a wheel and the keyboard
  // all work, and the dots only report where it stopped.
  useEffect(() => {
    const el = track.current
    if (!el) return
    const onScroll = () => {
      const w = el.firstElementChild?.getBoundingClientRect().width ?? 1
      setAt(Math.round(el.scrollLeft / (w + 12)))
      setEdge({
        start: el.scrollLeft <= 2,
        end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2,
      })
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [])

  function step(direction: 1 | -1) {
    const el = track.current
    const w = el?.firstElementChild?.getBoundingClientRect().width
    if (el && w) el.scrollBy({ left: direction * (w + 12), behavior: 'smooth' })
  }

  function go(i: number) {
    const el = track.current
    const slide = el?.children[Math.max(0, Math.min(SLIDES.length - 1, i))] as HTMLElement | undefined
    if (!el || !slide) return
    el.scrollTo({ left: slide.offsetLeft - el.offsetLeft, behavior: 'smooth' })
  }

  return (
    <section className="home-slides" aria-roledescription="carousel" aria-label={t('home.slidesLabel')}>
      <div className="home-slides__track" ref={track} tabIndex={0}>
        {SLIDES.map((name, i) => (
          <figure key={name} className="home-slides__slide" aria-label={`${i + 1} / ${SLIDES.length}`}>
            <img
              src={`/home/${name}.jpg`}
              alt={t(`home.slides.${i}`)}
              width={480}
              height={1041}
              loading={i < 2 ? 'eager' : 'lazy'}
              decoding="async"
            />
            <figcaption>{t(`home.slides.${i}`)}</figcaption>
          </figure>
        ))}
      </div>
      <div className="home-slides__nav">
        <button
          type="button"
          className="secondary home-slides__arrow"
          onClick={() => step(-1)}
          disabled={edge.start}
          aria-label={t('home.prev')}
        >
          ‹
        </button>
        <div className="home-slides__dots" role="tablist">
          {SLIDES.map((name, i) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={i === at}
              aria-label={`${i + 1}`}
              className={`home-slides__dot${i === at ? ' is-on' : ''}`}
              onClick={() => go(i)}
            />
          ))}
        </div>
        <button
          type="button"
          className="secondary home-slides__arrow"
          onClick={() => step(1)}
          disabled={edge.end}
          aria-label={t('home.next')}
        >
          ›
        </button>
      </div>
    </section>
  )
}

export function LandingPage() {
  const { t } = useTranslation()
  const { session } = useAuth()
  // The first four questions only; the rest are one link away on /help.
  const faq = (t('help.faq', { returnObjects: true }) as QA[]).slice(0, 4)

  return (
    <div className="home">
      <div className="paper home-hero">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <img src="/logos/logo-face.webp" alt="" width={64} height={64} className="home-hero__logo" />
          <LanguageSwitch />
        </div>
        <h1>{t('home.title')}</h1>
        <p className="home-hero__lead">{t('home.lead')}</p>
        <div className="home-hero__cta">
          {session ? (
            <Link className="link-button" to="/">
              {t('home.toMyDinners')} <Arrow />
            </Link>
          ) : (
            <>
              <Link className="link-button" to="/signup">
                {t('home.start')}
              </Link>
              <Link className="link-button link-button--ghost" to="/signin">
                {t('auth.signIn')}
              </Link>
            </>
          )}
        </div>
        <p className="muted" style={{ margin: 0 }}>{t('home.free')}</p>
      </div>

      <Slides />

      <section className="paper stack">
        <h2>{t('home.howTitle')}</h2>
        <ol className="home-steps">
          {STEPS.map((s, i) => (
            <li key={s.key} className="home-steps__step">
              <span className="home-steps__icon">
                <Icon name={s.icon} size={40} />
                <span className="home-steps__n">{i + 1}</span>
              </span>
              <span>
                <strong>{t(`home.steps.${s.key}.title`)}</strong>
                <span className="muted" style={{ display: 'block' }}>
                  {t(`home.steps.${s.key}.body`)}
                </span>
              </span>
            </li>
          ))}
        </ol>
        <p className="muted" style={{ margin: 0 }}>{t('home.kinds')}</p>
      </section>

      <section className="paper stack home-tutorial">
        <h2>{t('home.tutorialTitle')}</h2>
        <p style={{ margin: 0 }}>{t('home.tutorialBody')}</p>
        <Link className="link-button" to="/tutorial">
          {t('home.tutorialCta')} <Arrow />
        </Link>
      </section>

      <section className="paper stack">
        <h2>{t('home.faqTitle')}</h2>
        {faq.map((item) => (
          <Fold key={item.q} title={item.q}>
            {item.a.map((para) => (
              <p key={para}>{para}</p>
            ))}
          </Fold>
        ))}
        <Link to="/help">
          {t('home.allQuestions')} <Arrow />
        </Link>
      </section>

      <section className="paper stack" id="contact">
        <h2>{t('home.contactTitle')}</h2>
        <p style={{ margin: 0 }}>{t('home.contactBody')}</p>
        <ul className="home-contact">
          <li>
            <span aria-hidden="true">💡</span>
            <a href={`mailto:contact@covertcook.fr?subject=${encodeURIComponent(t('home.ideaSubject'))}`}>
              {t('home.idea')}
            </a>
          </li>
          <li>
            <span aria-hidden="true">🐞</span>
            {/* The in-app form when signed in (it attaches the build and the
                device); an address for everybody else. */}
            {session ? (
              <Link to="/report">{t('home.bug')}</Link>
            ) : (
              <a href={`mailto:contact@covertcook.fr?subject=${encodeURIComponent(t('home.bugSubject'))}`}>
                {t('home.bug')}
              </a>
            )}
          </li>
          <li>
            <span aria-hidden="true">✉️</span>
            <a href="mailto:contact@covertcook.fr">contact@covertcook.fr</a>
          </li>
          <li>
            <span aria-hidden="true">🍕</span>
            <Link to="/support">{t('home.tip')}</Link>
          </li>
        </ul>
      </section>

      <section className="paper stack">
        <h2>{t('home.installTitle')}</h2>
        <p style={{ margin: 0 }}>{t('home.installBody')}</p>
      </section>
    </div>
  )
}
