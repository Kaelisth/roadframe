import { timingBar,timingDock } from './launchPanel'
import { journalMarkup } from './journal'
import { studioMarkup } from './studio'
import { runsMarkup } from './runPanel'
import { atlasMarkup } from './atlas'
import { driveSettingsMarkup } from './driveSettings'
import { icon } from './icons'
import { mapMarkup, tachometer } from './instruments'

export const presets = ['night', 'dusk', 'day'] as const
export const metrics = [
  ['fps', 'FPS'], ['drawCalls', 'Draw calls'], ['triangles', 'Triangles'], ['geometries', 'Geometries'],
] as const
const directions = [
  ['KeyA', 'left', 'Steer left'], ['KeyD', 'right', 'Steer right'],
  ['KeyS', 'pedalBrake', 'Brake or reverse'], ['KeyW', 'pedal', 'Accelerate'],
  ['ShiftLeft', 'boost', 'Overtake boost'], ['Space', 'brake', 'Handbrake'],
] as const

function tool(action: string, glyph: Parameters<typeof icon>[0], description: string, attributes = '') {
  return `<button type="button" class="rf-tool" data-action="${action}" title="${description}" aria-label="${description}" ${attributes}>${icon(glyph,19)}</button>`
}

const wordmark = `<div class="rf-brand" aria-label="Roadframe">
  <svg viewBox="0 0 44 28" fill="currentColor" aria-hidden="true">
    <path d="M0 26 14 2h7L7 26Z" opacity=".7"/>
    <path d="M10 26 24 2h7L17 26Z" opacity=".9"/>
    <path d="M20 26 34 2h9L29 26Z"/>
  </svg>
  <b>ROADFRAME</b></div>`

function toolbar() {
  return `<header class="rf-toolbar">
    <div class="rf-identity">
      ${wordmark}
      <button class="rf-location" type="button" data-action="location" aria-label="Change destination" title="Change destination" aria-expanded="false" aria-controls="rf-settings">
        ${icon('pin',19)}
        <span><strong data-field="district"></strong><small data-field="cityline"></small></span>
        ${icon('down',14)}
      </button>
    </div>
    <div class="rf-sky-controls rf-housing">
      <div class="rf-lighting" role="group" aria-label="Time of day" aria-keyshortcuts="T">
        ${presets.map(preset => `<button type="button" data-preset="${preset}" aria-label="${preset} lighting" title="${preset} lighting (T)" aria-pressed="${preset === 'night'}">${icon(preset,16)}<span>${preset}</span></button>`).join('')}
      </div>
      <button type="button" class="rf-wet" data-action="wet" aria-label="Wet road" title="Wet road" aria-pressed="true">${icon('wet',16)}<span>Wet road</span></button>
    </div>
    <nav class="rf-tools" aria-label="Drive controls">
      <div class="rf-tools-main rf-housing">
        ${tool('cycle-camera','camera','Switch camera (C)','aria-keyshortcuts="C"')}
        ${tool('sound','mute','Unmute sound (M)','aria-keyshortcuts="M" aria-pressed="false"')}
        ${tool('pause','pause','Pause simulation','aria-keyshortcuts="Escape"')}
      </div>
      ${tool('settings','settings','Drive settings','aria-expanded="false" aria-controls="rf-settings"')}
    </nav>
  </header>
  <nav class="rf-utilities" aria-label="Display and help">
    ${tool('collapse','activity','Show telemetry (H)','aria-keyshortcuts="H" aria-expanded="false" aria-controls="rf-dock-body"')}
    ${tool('help','keyboard','Driving controls (?)','aria-keyshortcuts="?"')}
    ${tool('studio','aperture','Photo mode (K)','aria-keyshortcuts="K"')}
    ${tool('photo','photo','Hide HUD (P)','aria-keyshortcuts="P"')}
    ${tool('fullscreen','full','Enter fullscreen')}
  </nav>`
}

function telemetry() {
  return `<aside class="rf-dock" id="rf-dock-body" aria-labelledby="rf-telemetry" hidden>
    <div class="rf-panel-title">${icon('activity',18)}<h2 id="rf-telemetry">Telemetry</h2>
      ${tool('dock-close','close','Hide telemetry (H)')}
    </div>
    <div class="rf-sections">
      <dl class="rf-metrics">${metrics.map(([key, label]) => `<div><dt>${label}</dt><dd data-field="${key}">—</dd></div>`).join('')}</dl>
      ${timingDock()}
      <section class="rf-stream rf-panel-section">
        <div class="rf-grid" aria-hidden="true">${'<i></i>'.repeat(9)}</div>
        <div><h3>Tile stream</h3><span class="rf-tile" data-field="tile">— / — / —</span></div>
        <span class="rf-count" title="Loaded tiles / active window"><b data-field="loadedTiles">0</b> / 9</span>
      </section>
      <section class="rf-road rf-panel-section" aria-label="Road constraint">
        <div class="rf-panel-heading"><h3>Current road</h3><b data-field="roadClass">Searching</b></div>
        <dl class="rf-road-detail">
          <div><dt>Layer</dt><dd data-field="layer">—</dd></div>
          <div><dt>Structure</dt><dd data-field="brunnel">—</dd></div>
          <div><dt>Edge slide</dt><dd data-field="sliding">—</dd></div>
        </dl>
        <span class="rf-road-flow" data-field="flow" hidden></span>
        <div class="rf-road-controls rf-options">
          <button type="button" data-action="boundaries" aria-pressed="false" aria-keyshortcuts="B" title="Toggle centerlines and corridor limits (B)">${icon('road',14)} Road boundaries <kbd>B</kbd></button>
          ${tool('recenter','reset','Recenter on road (R)','aria-keyshortcuts="R"')}
        </div>
      </section>
      <section class="rf-source rf-panel-section">
        <div class="rf-panel-heading"><h3>Data source</h3><span class="rf-source-state" data-field="sourceState"><i></i><span data-field="source">Connecting</span></span></div>
        <div class="rf-options" role="group" aria-label="Map source">
          <button type="button" data-mode="auto" aria-pressed="true" title="Try OpenFreeMap with automatic fallback">Auto</button>
          <button type="button" data-mode="atlas" aria-pressed="false" title="Use the bundled streets near this departure">Offline</button>
          <button type="button" data-mode="mock" aria-pressed="false" title="Use deterministic offline tiles">Mock</button>
        </div>
      </section>
      <section class="rf-position rf-panel-section">
        <div class="rf-panel-heading"><h3>Coordinates</h3><span><b data-field="compactSpeed">0</b> km/h</span></div>
        <span data-field="coords">—</span>
      </section>
    </div>
  </aside>`
}

function help() {
  return `<dialog class="rf-dialog" aria-labelledby="rf-help-title">
    <div class="rf-panel-title">${icon('keyboard',20)}<h2 id="rf-help-title">Driving controls</h2>
    <button type="button" class="rf-tool" data-action="close" aria-label="Close controls">${icon('close', 18)}</button></div>
    <dl class="rf-help-keys">
      <div><dt>Accelerate / reverse</dt><dd><kbd>W</kbd><kbd>S</kbd><span>or</span><kbd>↑</kbd><kbd>↓</kbd></dd></div>
      <div><dt>Steer left / right</dt><dd><kbd>A</kbd><kbd>D</kbd><span>or</span><kbd>←</kbd><kbd>→</kbd></dd></div>
      <div><dt>Overtake boost</dt><dd><kbd>Shift</kbd><span>+</span><kbd>W</kbd></dd></div>
      <div><dt>Launch timer</dt><dd><kbd>U</kbd></dd></div>
      <div><dt>Auto / manual</dt><dd><kbd>V</kbd></dd></div>
      <div><dt>Shift down / up</dt><dd><kbd>Q</kbd><kbd>E</kbd></dd></div>
      <div><dt>Handbrake / drift</dt><dd><kbd>Space</kbd></dd></div>
      <div><dt>Recenter on road</dt><dd><kbd>R</kbd></dd></div>
      <div><dt>Road boundaries</dt><dd><kbd>B</kbd></dd></div>
      <div class="rf-camera-key"><dt>Cycle camera</dt><dd><kbd>C</kbd></dd></div>
      <div class="rf-orbit-key"><dt>Orbit while parked</dt><dd>Drag the scene</dd></div>
      <div><dt>Mute / unmute</dt><dd><kbd>M</kbd></dd></div>
      <div><dt>City drives</dt><dd><kbd>J</kbd></dd></div>
      <div><dt>Travel book</dt><dd><kbd>L</kbd></dd></div>
      <div><dt>City map</dt><dd><kbd>G</kbd></dd></div>
      <div><dt>Toggle telemetry</dt><dd><kbd>H</kbd></dd></div>
      <div><dt>Cycle lighting</dt><dd><kbd>T</kbd></dd></div>
      <div class="rf-studio-key"><dt>Photo mode</dt><dd><kbd>K</kbd></dd></div>
      <div class="rf-studio-key"><dt>Drone in photo mode</dt><dd><kbd>N</kbd></dd></div>
      <div class="rf-studio-key"><dt>3D workshop</dt><dd><kbd>I</kbd></dd></div>
      <div class="rf-trail-key" hidden><dt>Eldhusøya walk</dt><dd><kbd>F</kbd></dd></div>
      <div><dt>Hide / show HUD</dt><dd><kbd>P</kbd></dd></div>
      <div><dt>Pause / resume</dt><dd><kbd>Esc</kbd></dd></div>
    </dl>
    <details class="rf-pad-help">
      <summary>Gamepad</summary>
      <dl class="rf-help-keys">
        <div><dt>Accelerate / reverse</dt><dd><kbd>RT</kbd><kbd>LT</kbd></dd></div>
        <div><dt>Steer left / right</dt><dd>Left stick</dd></div>
        <div><dt>Boost</dt><dd><kbd>A</kbd></dd></div>
        <div><dt>Shift down / up</dt><dd><kbd>LB</kbd><kbd>RB</kbd></dd></div>
        <div><dt>Handbrake / drift</dt><dd><kbd>X</kbd></dd></div>
        <div><dt>Recenter on road</dt><dd><kbd>B</kbd></dd></div>
        <div class="rf-camera-key"><dt>Cycle camera</dt><dd><kbd>Y</kbd></dd></div>
        <div class="rf-trail-key" hidden><dt>Eldhusøya walk</dt><dd><kbd>L3</kbd></dd></div>
        <div><dt>Pause / resume</dt><dd><kbd>Start</kbd></dd></div>
      </dl>
    </details>
    <button type="button" class="rf-reset" data-action="reset">${icon('reset', 15)}Return to departure point</button>
  </dialog>`
}

export function layout() {
  return `<div class="rf-shade" aria-hidden="true"></div>
    ${toolbar()}
    ${runsMarkup}
    <aside class="rf-map" aria-label="Local map">
      ${mapMarkup}
      <span class="rf-map-notice" role="status" hidden>Map mode · WebGL 2 unavailable</span>
      <span class="rf-pin-meter" hidden></span>
      <button type="button" class="rf-map-action" data-action="map" aria-label="City map (G)" title="City map (G)" aria-keyshortcuts="G"></button>
      <span class="rf-heading">${icon('compass',13)}<b data-field="heading">000°</b><span data-field="cardinal">N</span></span>
    </aside>
    ${tachometer()}
    ${timingBar()}
    <div class="rf-shortcuts" aria-label="Keyboard controls">
      <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Drive</span>
      <span><kbd>Shift</kbd> Boost</span>
      <span><kbd>Space</kbd> Drift</span>
      <span><kbd>C</kbd> Camera</span>
    </div>
    <div class="rf-touch" aria-label="Touch driving controls">
      <button type="button" data-shift="-1" aria-label="Downshift" aria-keyshortcuts="Q">−</button>
      <button type="button" data-shift="1" aria-label="Upshift" aria-keyshortcuts="E">+</button>
      ${directions.map(([code, name, label]) => `<button type="button" data-drive="${code}" aria-label="${label}">${icon(name, 25)}</button>`).join('')}
    </div>
    <button type="button" class="rf-halt" data-action="resume" aria-label="Resume simulation" hidden>${icon('play',16)} Resume</button>
    <aside class="rf-google-credit" aria-label="Photorealistic imagery attribution" hidden>
      <img alt="Google Maps"><span data-field="imageryCredit"></span>
    </aside>
    <div class="rf-credits" data-map-credit="norway" hidden>
      <a href="https://www.kartverket.no/en/api-and-data/terms-of-use" target="_blank" rel="noopener noreferrer">© Kartverket</a>·<a href="https://www.vegvesen.no/fag/teknologi/nasjonal-vegdatabank/" target="_blank" rel="noopener noreferrer">Statens vegvesen</a>·<a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noopener noreferrer">Overture</a>·<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
    </div>
    <div class="rf-credits" data-map-credit="streets"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a><span>·</span><a href="https://openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a><span>·</span><a href="https://openfreemap.org/" target="_blank" rel="noopener noreferrer">OpenFreeMap</a></div>
    ${driveSettingsMarkup()}
    ${telemetry()}
    <div class="rf-toast" role="status" hidden></div>
    ${help()}
    ${atlasMarkup}
    ${journalMarkup}
    ${studioMarkup}`
}
