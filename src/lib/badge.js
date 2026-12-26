// Zähler-Abzeichen am App-Symbol (Badging API).
//
// Auf iOS funktioniert das nur in der installierten Web-App und nur, wenn
// Benachrichtigungen erlaubt sind – beides hat Cyclog ohnehin. Im Browser-Tab
// und auf Geräten ohne Unterstützung passiert schlicht nichts.
//
// Bewusst still: Ein Abzeichen ist Beiwerk. Scheitert es, soll die App
// weiterlaufen, nicht eine Fehlermeldung zeigen.
export function setBadge(count) {
  const n = Math.max(0, Math.round(Number(count) || 0))
  try {
    if (n > 0) {
      if (typeof navigator?.setAppBadge === 'function') navigator.setAppBadge(n).catch(() => {})
    } else if (typeof navigator?.clearAppBadge === 'function') {
      navigator.clearAppBadge().catch(() => {})
    }
  } catch { /* nicht unterstützt – kein Grund, irgendetwas zu melden */ }
}

export const badgeSupported = () =>
  typeof navigator !== 'undefined' && typeof navigator.setAppBadge === 'function'
