import { useRef } from 'react'
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react'
import { useLanguage } from '../i18n/LanguageContext'

type TableQrStandeeProps = {
  title: string
  kicker: string
  specialty: string
  subtitle?: string
  doctorLabel?: string
  doctorName?: string
  showVerifiedBadge?: boolean
  address?: string
  url: string
  cta: string
  filename: string
  printTitle: string
  accentColor?: string
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }
    return entities[character] ?? character
  })

const TableQrStandee = ({
  title,
  kicker,
  specialty,
  subtitle,
  doctorLabel,
  doctorName,
  showVerifiedBadge = false,
  address,
  url,
  cta,
  filename,
  printTitle,
  accentColor = '#0F766E',
}: TableQrStandeeProps) => {
  const { t } = useLanguage()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const accent = /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : '#0F766E'

  const downloadPng = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.toBlob((blob) => {
      if (!blob) return
      const objectUrl = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    }, 'image/png')
  }

  const printStandee = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const qrDataUrl = canvas.toDataURL('image/png')
    const badgeUrl = `${window.location.origin}/badges/council-verified.png`
    const doctorLine =
      doctorName && doctorLabel
        ? `${escapeHtml(doctorLabel)}: ${escapeHtml(doctorName)}`
        : doctorName
          ? escapeHtml(doctorName)
          : ''
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(printTitle)}</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #ffffff; color: #142D4E; font-family: "Segoe UI", Arial, sans-serif; }
  .sheet { width: 124mm; margin: 0 auto; padding: 10mm 9mm 8mm; border: 1.6mm solid #142D4E; border-radius: 7mm; text-align: center; }
  .kicker { margin: 0; font-size: 9.5pt; font-weight: 800; letter-spacing: 0.18em; text-transform: uppercase; color: ${accent}; }
  h1 { margin: 5mm 0 0; font-size: 25pt; line-height: 1.12; letter-spacing: -0.01em; color: #142D4E; }
  .specialty { display: inline-block; margin-top: 3mm; padding: 1.8mm 5mm; border-radius: 999px; background: ${accent}; color: #ffffff; font-size: 11pt; font-weight: 800; }
  .subtitle { margin: 2.5mm 0 0; font-size: 10pt; color: #475569; }
  .doctor { display: flex; align-items: center; justify-content: center; gap: 2mm; margin-top: 5mm; font-size: 12pt; font-weight: 800; color: #142D4E; }
  .doctor img { width: 6.5mm; height: 6.5mm; object-fit: contain; }
  .qr-wrap { width: 82mm; margin: 7mm auto 0; padding: 3mm; border: 0.5mm solid #CBD5E1; border-radius: 5mm; background: #ffffff; }
  .qr-wrap img { display: block; width: 100%; height: auto; }
  .cta { margin: 5mm auto 0; max-width: 102mm; font-size: 13pt; font-weight: 800; line-height: 1.35; color: #142D4E; }
  .url { margin: 2mm 0 0; font-family: Consolas, "Courier New", monospace; font-size: 8.5pt; color: #64748B; word-break: break-all; }
  .address { margin: 2mm 0 0; font-size: 9pt; line-height: 1.4; color: #64748B; }
  .footer { margin: 7mm 0 0; padding-top: 4mm; border-top: 0.3mm solid #E2E8F0; font-size: 8pt; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #94A3B8; }
</style>
</head>
<body>
  <main class="sheet">
    <p class="kicker">${escapeHtml(kicker)}</p>
    <h1>${escapeHtml(title)}</h1>
    <span class="specialty">${escapeHtml(specialty)}</span>
    ${subtitle ? `<p class="subtitle">${escapeHtml(subtitle)}</p>` : ''}
    ${doctorLine ? `<div class="doctor">${showVerifiedBadge ? `<img src="${escapeHtml(badgeUrl)}" alt="" />` : ''}<span>${doctorLine}</span></div>` : ''}
    <div class="qr-wrap"><img src="${qrDataUrl}" alt="${escapeHtml(t('Table QR code'))}" /></div>
    <p class="cta">${escapeHtml(cta)}</p>
    <p class="url">${escapeHtml(url)}</p>
    ${address ? `<p class="address">${escapeHtml(address)}</p>` : ''}
    <p class="footer">${escapeHtml(t('Powered by GRAVIX TECH'))}</p>
  </main>
</body>
</html>`
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.style.position = 'fixed'
    frame.style.right = '0'
    frame.style.bottom = '0'
    frame.style.width = '0'
    frame.style.height = '0'
    frame.style.border = '0'
    document.body.appendChild(frame)
    const frameDocument = frame.contentDocument
    const frameWindow = frame.contentWindow
    if (!frameDocument || !frameWindow) {
      frame.remove()
      return
    }
    let printed = false
    const runPrint = () => {
      if (printed) return
      printed = true
      frameWindow.focus()
      frameWindow.print()
      window.setTimeout(() => frame.remove(), 1000)
    }
    frame.onload = runPrint
    frameDocument.open()
    frameDocument.write(html)
    frameDocument.close()
    window.setTimeout(runPrint, 350)
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_10px_rgba(20,45,78,0.04)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#16A6A1]">
            {t('Permanent Table QR Standee')}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            {t('Print a permanent standee for your reception desk. The QR never changes.')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={printStandee}
            className="min-h-[40px] rounded-xl bg-[#16A6A1] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#128A86]"
          >
            {t('Print Table Standee')}
          </button>
          <button
            type="button"
            onClick={downloadPng}
            className="min-h-[40px] rounded-xl border border-slate-300 px-4 text-sm font-semibold text-[#142D4E] transition-colors hover:border-[#16A6A1]"
          >
            {t('Download QR PNG')}
          </button>
        </div>
      </div>

      <div className="mt-4 flex justify-center">
        <div className="w-full max-w-sm mx-auto rounded-[2rem] border-2 border-[#142D4E] bg-white px-6 py-7 text-center shadow-[0_10px_30px_rgba(20,45,78,0.08)]">
          <p
            className="text-[11px] font-bold uppercase tracking-[0.2em]"
            style={{ color: accent }}
          >
            {kicker}
          </p>
          <h3 className="mt-2 text-2xl font-extrabold leading-tight text-[#142D4E]">
            {title}
          </h3>
          <span
            className="mt-3 inline-flex rounded-full px-3 py-1 text-xs font-bold text-white"
            style={{ backgroundColor: accent }}
          >
            {specialty}
          </span>
          {doctorName && (
            <div className="mt-4 flex items-center justify-center gap-2">
              {showVerifiedBadge && (
                <img
                  src="/badges/council-verified.png"
                  alt=""
                  className="h-6 w-6 shrink-0 object-contain"
                />
              )}
              <p className="text-sm font-bold text-[#142D4E]">
                {doctorLabel ? `${doctorLabel}: ` : ''}
                {doctorName}
              </p>
            </div>
          )}
          {subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}
          <div className="w-40 h-40 mx-auto mt-5 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <QRCodeSVG
              value={url}
              size={160}
              width={160}
              height={160}
              level="H"
              bgColor="#FFFFFF"
              fgColor="#0B1B2B"
              marginSize={4}
              className="w-full h-full block"
              aria-label={t('Table QR code')}
            />
            <QRCodeCanvas
              ref={canvasRef}
              value={url}
              size={1024}
              level="H"
              bgColor="#FFFFFF"
              fgColor="#0B1B2B"
              marginSize={4}
              className="hidden"
              aria-hidden="true"
            />
          </div>
          <p className="mt-4 text-sm font-extrabold leading-snug text-[#142D4E]">
            {cta}
          </p>
          <p className="mt-2 break-all font-mono text-[10px] text-slate-500">{url}</p>
          {address && <p className="mt-2 text-[11px] text-slate-500">{address}</p>}
          <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            {t('Powered by GRAVIX TECH')}
          </p>
        </div>
      </div>
    </section>
  )
}

export default TableQrStandee
