// Turning a photograph into a square, two ways: choose which part stays, or
// keep all of it on a ground that fills the rest. The preview and the file
// that is sent are drawn by the same function, so they cannot disagree.

/** 'crop' cuts; the others keep the whole photograph and fill around it. */
export const SQUARE_STYLES = ['crop', 'blur', 'cloth', 'grass', 'wood'] as const
export type SquareStyle = (typeof SQUARE_STYLES)[number]

export interface SquareChoice {
  style: SquareStyle
  /** 1 = the largest square that fits; more = closer. Only for 'crop'. */
  zoom: number
  /** Where the square sits in what is left over, 0 to 1 each way. */
  x: number
  y: number
}

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** The room left around the photograph on a drawn ground. */
const MARGIN = 0.06

/** Where the whole photograph lands on a square of side `side`. */
export function placePhoto(width: number, height: number, side: number, c: SquareChoice): Box {
  if (c.style === 'crop') {
    const scale = (side / Math.min(width, height)) * c.zoom
    const w = width * scale
    const h = height * scale
    return { x: (side - w) * c.x, y: (side - h) * c.y, width: w, height: h }
  }
  const room = c.style === 'blur' ? side : side * (1 - 2 * MARGIN)
  const scale = room / Math.max(width, height)
  const w = width * scale
  const h = height * scale
  return { x: (side - w) / 2, y: (side - h) / 2, width: w, height: h }
}

const clamp = (n: number) => Math.min(1, Math.max(0, n))

/** The choice after the photograph was dragged by (dx, dy) on that square. */
export function dragPhoto(width: number, height: number, side: number, c: SquareChoice, dx: number, dy: number) {
  const box = placePhoto(width, height, side, c)
  const spareX = side - box.width
  const spareY = side - box.height
  return {
    ...c,
    x: spareX < -0.5 ? clamp(c.x + dx / spareX) : c.x,
    y: spareY < -0.5 ? clamp(c.y + dy / spareY) : c.y,
  }
}

export function drawSquare(
  canvas: HTMLCanvasElement,
  photo: HTMLCanvasElement,
  choice: SquareChoice,
  grass: HTMLImageElement | null,
) {
  const side = canvas.width
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.imageSmoothingQuality = 'high'
  ctx.fillStyle = '#fffcf6'
  ctx.fillRect(0, 0, side, side)

  if (choice.style === 'blur') blurred(ctx, photo, side)
  if (choice.style === 'cloth') cloth(ctx, side)
  if (choice.style === 'wood') wood(ctx, side)
  if (choice.style === 'grass') {
    ctx.fillStyle = '#44782a'
    ctx.fillRect(0, 0, side, side)
    const tile = side / 3
    if (grass) {
      for (let y = 0; y < side; y += tile) for (let x = 0; x < side; x += tile) ctx.drawImage(grass, x, y, tile, tile)
    }
  }

  const box = placePhoto(photo.width, photo.height, side, choice)
  if (choice.style !== 'crop' && choice.style !== 'blur') {
    // A white edge, like a print laid on the table.
    const edge = side * 0.012
    ctx.fillStyle = '#fff'
    ctx.fillRect(box.x - edge, box.y - edge, box.width + 2 * edge, box.height + 2 * edge)
  }
  ctx.drawImage(photo, box.x, box.y, box.width, box.height)
}

/** The photograph itself, enlarged and out of focus. Shrunk to a few pixels
 *  and stretched back: canvas filters do not exist in every Safari. */
function blurred(ctx: CanvasRenderingContext2D, photo: HTMLCanvasElement, side: number) {
  let from = photo
  for (const size of [128, 24]) {
    const small = document.createElement('canvas')
    small.width = size
    small.height = size
    const s = small.getContext('2d')
    if (!s) return
    s.imageSmoothingQuality = 'high'
    const cut = Math.min(from.width, from.height)
    s.drawImage(from, (from.width - cut) / 2, (from.height - cut) / 2, cut, cut, 0, 0, size, size)
    from = small
  }
  // A little past the edges, where stretching leaves a pale rim.
  ctx.drawImage(from, -side * 0.04, -side * 0.04, side * 1.08, side * 1.08)
}

/** The app's gingham. */
function cloth(ctx: CanvasRenderingContext2D, side: number) {
  const square = side / 18
  ctx.fillStyle = 'rgba(198, 32, 44, 0.5)'
  for (let i = 0; i < 18; i += 2) {
    ctx.fillRect(i * square, 0, square, side)
    ctx.fillRect(0, i * square, side, square)
  }
}

/** Planks, in the colours of the app's wooden table. */
function wood(ctx: CanvasRenderingContext2D, side: number) {
  const plank = side / 7
  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = ['#8a5a34', '#93623a', '#83542f'][i % 3]
    ctx.fillRect(i * plank, 0, plank, side)
    ctx.fillStyle = 'rgba(60, 34, 16, 0.12)'
    for (const at of [0.22, 0.48, 0.79]) ctx.fillRect((i + at) * plank, 0, side / 400, side)
    ctx.fillStyle = '#5c381f'
    ctx.fillRect(i * plank, 0, side / 250, side)
  }
}
