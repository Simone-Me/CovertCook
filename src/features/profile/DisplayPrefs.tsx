import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Fold } from '../../components/Fold'
import { Icon } from '../../components/Icon'
import {
  BACKDROPS,
  countdownHidden,
  getBackdrop,
  getHolder,
  HOLDERS,
  setBackdrop,
  setHolder,
  getTextStep,
  setCountdownHidden,
  setTextStep,
  sizeName,
  TEXT_STEPS,
  type TextSizeName,
} from '../../lib/prefs'
import { Envelope } from '../rounds/Envelope'

const WORDS: TextSizeName[] = ['small', 'medium', 'large']

/** How this device shows things: text size, background, drawers, countdown. */
export function DisplayPrefs() {
  const { t } = useTranslation()
  const [step, setStep] = useState(getTextStep)
  const [hidden, setHidden] = useState(countdownHidden)
  const current = sizeName(step)
  const [backdrop, setChosen] = useState(getBackdrop)
  const [holder, setChosenHolder] = useState(getHolder)

  return (
    <Fold title={t('display.title')} aside={t(`display.size.${current}`)}>
      <div className="stack card">
        <label htmlFor="text-size">{t('display.textSize')}</label>

        {/* The three words sit above the bar; the one the knob is nearest to
            is lit, so the words themselves say where you are. */}
        <div className="sizescale__words" aria-hidden="true">
          {WORDS.map((w) => (
            <span key={w} className={w === current ? 'is-on' : undefined}>
              {t(`display.size.${w}`)}
            </span>
          ))}
        </div>

        <input
          id="text-size"
          type="range"
          className="sizescale__bar"
          min={0}
          max={TEXT_STEPS - 1}
          step={1}
          value={step}
          onChange={(e) => {
            const next = Number(e.target.value)
            setStep(next)
            setTextStep(next)
          }}
          aria-valuetext={t(`display.size.${current}`)}
        />

        {/* The notches, drawn: nine stops, so a stop is something you can see
            and not a guess about how far a knob has travelled. */}
        <div className="sizescale__ticks" aria-hidden="true">
          {Array.from({ length: TEXT_STEPS }, (_, i) => (
            <span key={i} className={i === step ? 'is-on' : undefined} />
          ))}
        </div>

        <span id="backdrop-label">{t('display.backdrop.title')}</span>
        <div className="backdrops" role="radiogroup" aria-labelledby="backdrop-label">
          {BACKDROPS.map((b) => (
            <button
              key={b}
              type="button"
              role="radio"
              aria-checked={backdrop === b}
              className={`backdrops__pick${backdrop === b ? ' is-on' : ''}`}
              onClick={() => {
                setChosen(b)
                setBackdrop(b)
              }}
            >
              <span className={`backdrops__swatch is-${b}`} aria-hidden="true" />
              {t(`display.backdrop.${b}`)}
            </button>
          ))}
        </div>
        <p className="muted" style={{ margin: 0 }}>{t('display.backdrop.hint')}</p>

        <span id="holder-label">{t('display.holder.title')}</span>
        <div className="backdrops" role="radiogroup" aria-labelledby="holder-label">
          {HOLDERS.map((h) => (
            <button
              key={h}
              type="button"
              role="radio"
              aria-checked={holder === h}
              className={`backdrops__pick${holder === h ? ' is-on' : ''}`}
              onClick={() => {
                setChosenHolder(h)
                setHolder(h)
              }}
            >
              <span className={`backdrops__swatch is-holder-${h}`} aria-hidden="true" />
              {t(`display.holder.${h}`)}
            </button>
          ))}
        </div>
        {/* Two of them as they will look: there is no dinner on this page, so
            without these the choice seemed to do nothing. */}
        <div className="holderpreview cloth" aria-hidden="true" inert>
          <Envelope icon={<Icon name="chefs" />} name={t('rounds.drawers.chefs')} badge={2} tilt={1} />
          <Envelope
            icon={<Icon name="messages" />}
            name={t('rounds.drawers.messages')}
            meta={t('rounds.drawers.messagesMeta')}
            tilt={2}
          />
        </div>
        <p className="muted" style={{ margin: 0 }}>{t('display.holder.hint')}</p>

        <label className="row">
          <input
            type="checkbox"
            style={{ width: 'auto' }}
            checked={!hidden}
            onChange={(e) => {
              setHidden(!e.target.checked)
              setCountdownHidden(!e.target.checked)
            }}
          />
          <span>{t('display.countdown')}</span>
        </label>
      </div>
    </Fold>
  )
}
