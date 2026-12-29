// Turns one element of the page into a PNG and hands it to the user.
//
// Resolves to how it was delivered: 'copied', 'shared', 'downloaded', or
// 'cancelled' when the user closed the share sheet. Throws if rendering fails.
export async function copyAsImage(element, caption, filename) {
  const png = renderPng(element, caption)

  try {
    // Safari/iOS only allows this inside the click itself, so hand over the
    // pending promise and don't await anything before this line.
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
    return 'copied'
  } catch (err) {
    console.warn('Clipboard image not available, falling back:', err)
  }

  const file = new File([await png], `${filename}.png`, { type: 'image/png' })

  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (err) {
      if (err.name === 'AbortError') return 'cancelled'
      console.warn('Sharing failed, downloading instead:', err)
    }
  }

  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
  return 'downloaded'
}

async function renderPng(element, caption) {
  const { default: html2canvas } = await import('html2canvas')

  // html2canvas finds text baselines with a probe image in this page's <body>.
  // Tailwind makes images block-level, which would draw all text too low.
  const probeFix = document.createElement('style')
  probeFix.textContent = 'body > div > img[width="1"] { display: inline }'
  document.head.append(probeFix)

  let canvas
  try {
    canvas = await html2canvas(element, {
      scale: 2,
      backgroundColor: '#030712', // the page's gray-950; cards are translucent
      windowWidth: 1100, // desktop (md:) layout, also when copied on a phone
      logging: false,
      onclone: (_, clone) => prepareClone(clone, caption)
    })
  } finally {
    probeFix.remove()
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not create the image')), 'image/png')
  })
}

function prepareClone(clone, caption) {
  const isDetails = clone.tagName === 'DETAILS'
  if (isDetails) clone.open = true

  // html2canvas also draws the hidden contents of a closed <details>, and turns
  // the summary's triangle into a list number.
  clone.querySelectorAll('details:not([open]) > :not(summary)').forEach(el => el.remove())
  clone.querySelectorAll('summary').forEach(el => { el.style.display = 'block' })

  const { getComputedStyle } = clone.ownerDocument.defaultView

  clone.querySelectorAll('*').forEach(el => {
    if (el.closest('svg')) {
      // SVGs are drawn as standalone images, where currentColor would be black
      if (el.tagName === 'svg') el.style.color = getComputedStyle(el).color
      return
    }

    const style = getComputedStyle(el)
    if (style.textOverflow === 'ellipsis') el.style.whiteSpace = 'normal'
    if (style.overflow !== 'visible') el.style.overflow = 'visible'
    if (style.maxHeight !== 'none') el.style.maxHeight = 'none'
  })

  if (caption) {
    const line = clone.ownerDocument.createElement('div')
    line.textContent = caption
    // Cards have their own padding, <details> don't
    line.className = `text-xs text-white/60 ${isDetails ? 'px-4 pb-3' : 'mb-3'}`
    clone.prepend(line)
    // Bare tables would otherwise touch the edge of the picture
    if (!isDetails && getComputedStyle(clone).paddingLeft === '0px') clone.style.padding = '16px'
  }

  // A table wider than its scroll area would be cut off at the card's edge
  const hidden = Math.max(0, ...[...clone.querySelectorAll('table')]
    .map(table => table.offsetWidth - table.parentElement.clientWidth))
  if (hidden) clone.style.minWidth = `${clone.offsetWidth + hidden}px`
}
