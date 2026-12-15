import { readLanguage } from '../ui/language'

/** Covers shader compilation, blocked renderers and recoverable mobile GPU resets. */
export class Startup {
  private panel = document.getElementById('boot')!
  private message = this.panel.querySelector('small')!
  private link = this.panel.querySelector('a')!
  private timeout = 0
  private registered = false

  constructor() { this.show('starting') }

  get waiting() { return !this.panel.hasAttribute('data-ready') }

  show(reason: 'starting' | 'interrupted' | 'failed') {
    const zh = readLanguage() === 'zh'
    this.panel.removeAttribute('data-ready')
    this.panel.removeAttribute('aria-hidden')
    this.message.textContent = {
      starting: zh ? '正在载入城市街道…' : 'Loading city streets…',
      interrupted: zh ? '图形设备暂时中断，正在恢复…' : 'Restoring your graphics session…',
      failed: zh ? '城市未能载入。可以重试，或使用轻量地图模式。' : 'The city could not start. Retry or use map mode.',
    }[reason]
    const mapOnly = useMapMode()
    this.link.textContent = mapOnly ? (zh ? '重试' : 'Retry') : (zh ? '切换到地图模式' : 'Open in map mode')
    this.link.hidden = reason!=='failed'
    clearTimeout(this.timeout)
    if (reason!=='failed') this.timeout = window.setTimeout(()=>{this.link.hidden=false},8000)
  }

  ready() {
    if (!this.waiting) return
    this.panel.setAttribute('data-ready','')
    this.panel.setAttribute('aria-hidden','true')
    this.link.hidden = true
    clearTimeout(this.timeout)
    if (import.meta.env.PROD && import.meta.env.MODE !== 'portable' && !this.registered && window.top === window && isSecureContext &&
        location.protocol !== 'file:' && 'serviceWorker' in navigator) {
      this.registered = true
      // Installation is opportunistic. Private browsing may disallow caches.
      try {
        void navigator.serviceWorker.register('./shell-worker.js', {updateViaCache:'none'}).catch(()=>{})
      } catch { /* Browser policy does not permit service workers. */ }
    }
  }

  dispose() { clearTimeout(this.timeout) }
}

export const useMapMode = () => new URLSearchParams(location.search).get('renderer') === 'map'
