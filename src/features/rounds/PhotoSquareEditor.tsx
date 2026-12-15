import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { canvasToJpeg } from '../../lib/photo'
import { dragPhoto, drawSquare, SQUARE_STYLES, type SquareChoice } from '../../lib/photoSquare'

// What is sent. The preview is the same canvas, shown smaller.
const SIDE = 1600
const STEP = SIDE / 40

/**
 * The photograph before it is sent, as the square it will become: drag it to
 * choose what stays, or keep it whole on a blurred, cloth, lawn or wooden
 * ground. Everything happens on this device.
 */
export function PhotoSquareEditor({
  photo,
  busy,
  onUse,
  onCancel,
}: {
  photo: HTMLCanvasElement
  busy: boolean
  onUse: (square: Blob) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const canvas = useRef<HTMLCanvasElement>(null)
  const last = useRef<{ x: number; y: number } | null>(null)
  const [choice, setChoice] = useState<SquareChoice>({ style: 'crop', zoom: 1, x: 0.5, y: 0.5 })
  const [grass, setGrass] = useState<HTMLImageElement | null>(null)
  const cropping = choice.style === 'crop'

  useEffect(() => {
    const img = new Image()
    img.onload = () => setGrass(img)
    img.src = '/backgrounds/grass.svg'
  }, [])

  useEffect(() => {
    if (canvas.current) drawSquare(canvas.current, photo, choice, grass)
  }, [photo, choice, grass])

  function move(dx: number, dy: number) {
    setChoice((c) => dragPhoto(photo.width, photo.height, SIDE, c, dx, dy))
  }

  async function use() {
    if (canvas.current) onUse(await canvasToJpeg(canvas.current))
  }

  return (
    <div className="stack card">
      <canvas
        ref={canvas}
        width={SIDE}
        height={SIDE}
        className={`squarephoto${cropping ? ' is-movable' : ''}`}
        role="img"
        aria-label={t(cropping ? 'album.square.dragHint' : 'album.square.preview')}
        tabIndex={cropping ? 0 : undefined}
        onPointerDown={(e) => {
          if (!cropping) return
          e.currentTarget.setPointerCapture(e.pointerId)
          last.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerMove={(e) => {
          if (!last.current) return
          const ratio = SIDE / e.currentTarget.clientWidth
          move((e.clientX - last.current.x) * ratio, (e.clientY - last.current.y) * ratio)
          last.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerUp={() => (last.current = null)}
        onPointerCancel={() => (last.current = null)}
        onKeyDown={(e) => {
          const by = { ArrowLeft: [STEP, 0], ArrowRight: [-STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP] }[e.key]
          if (!by || !cropping) return
          e.preventDefault()
          move(by[0], by[1])
        }}
      />

      <div className="backdrops" role="radiogroup" aria-label={t('album.square.title')}>
        {SQUARE_STYLES.map((style) => (
          <button
            key={style}
            type="button"
            role="radio"
            aria-checked={choice.style === style}
            className={`backdrops__pick${choice.style === style ? ' is-on' : ''}`}
            onClick={() => setChoice((c) => ({ ...c, style }))}
          >
            <span className={`backdrops__swatch is-${style}`} aria-hidden="true" />
            {t(`album.square.${style}`)}
          </button>
        ))}
      </div>

      {cropping && (
        <>
          <p className="muted" style={{ margin: 0 }}>{t('album.square.dragHint')}</p>
          <label htmlFor="square-zoom">{t('album.square.zoom')}</label>
          <input
            id="square-zoom"
            type="range"
            min={1}
            max={3}
            step={0.05}
            value={choice.zoom}
            onChange={(e) => setChoice((c) => ({ ...c, zoom: Number(e.target.value) }))}
          />
        </>
      )}

      <div className="row">
        <button type="button" disabled={busy} onClick={use}>
          {t(busy ? 'album.working' : 'album.square.use')}
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={onCancel}>
          {t('album.square.cancel')}
        </button>
      </div>
    </div>
  )
}
