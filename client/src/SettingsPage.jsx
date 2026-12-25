import Icon from "./icons.jsx";
import ParticleOrb from "./ParticleOrb.jsx";
import { Ring, Gauge, Bar } from "./TrackerDashboard.jsx";
import { THEMES, MODES, GLASS, GLASS_BGS, ACCENTS, RINGS, ORBS, BARS, GAUGES, MOTION, paletteFor, accentColor } from "./settings.js";
import AccountSection from "./AccountSection.jsx";


// one choosable option: a preview on top, its name underneath
function Tile({ on, onPick, label, desc, children, wide }) {
  return (
    <button role="radio" aria-checked={on} className={`st-tile${on ? " on" : ""}${wide ? " wide" : ""}`} onClick={onPick}>
      <div className="st-prev">{children}</div>
      <div className="st-name">
        <span><b>{label}</b>{desc && <small>{desc}</small>}</span>
        <i>{on && <Icon name="check" size={13} stroke={3} />}</i>
      </div>
    </button>
  );
}

function Section({ title, hint, children, dim }) {
  return (
    <section className={`st-sec${dim ? " dim" : ""}`}>
      <div className="st-sec-head"><h3>{title}</h3>{hint && <small>{hint}</small>}</div>
      <div className="st-grid" role="radiogroup" aria-label={title}>{children}</div>
    </section>
  );
}

// small drawing of each theme
function ThemeMock({ id, accent }) {
  if (id === "classic") {
    return (
      <div className="mk mk-light">
        <div className="mk-side" />
        <svg viewBox="0 0 60 60" className="mk-plant"><path d="M30 52V30" stroke="#4c8b35" strokeWidth="2.5" /><path d="M30 34C30 22 36 14 48 13c0 12-7 20-18 21z" fill="#7cc24a" /><path d="M30 38C30 28 23 21 12 20c0 11 7 17 18 18z" fill="#4c9a35" /><path d="M20 50h20l-3 8H23z" fill="#efe9de" /></svg>
        <div className="mk-cards"><i style={{ background: "#b8e05a" }} /><i /><i style={{ background: "#8a9b95" }} /></div>
      </div>
    );
  }
  const pulse = id === "pulse";
  return (
    <div className="mk mk-dark" style={{ "--a": accent }}>
      <div className="mk-rings">{[0, 1, 2].map(i => <i key={i} className={pulse ? "smooth" : ""} />)}</div>
      <div className={`mk-orb${pulse ? " sphere" : ""}`} />
      <div className={`mk-bar${pulse ? " striped" : ""}`}><u /></div>
      <div className={`mk-bar${pulse ? " striped" : ""}`}><u style={{ width: "40%" }} /></div>
    </div>
  );
}

export default function SettingsPage({ settings: s, set, reset, auth, devices, devOnline, now }) {
  const accent = accentColor(s) ?? "#3ee07f";
  const K = paletteFor(s);
  const light = s.theme === "classic";
  const still = s.motion === "off";
  const white = !light && s.mode === "white";

  return (
    <div className="content settings">
      <div className="st-top">
        <div>
          <h2>Settings</h2>
          <p>Choose how FloraSense looks. Changes apply everywhere right away and are saved in this browser.</p>
        </div>
        <button className="st-reset" onClick={reset}><Icon name="arrow" size={14} style={{ transform: "rotate(180deg)" }} />Reset to default</button>
      </div>

      {auth?.user && <AccountSection auth={auth} devices={devices} devOnline={devOnline} now={now} />}

      <Section title="Theme" hint="Picking a theme also sets its matching effect, bars and gauge. You can change those below.">
        {THEMES.map(t => (
          <Tile key={t.id} on={s.theme === t.id} onPick={() => set("theme", t.id)} label={t.label} desc={t.desc} wide>
            <ThemeMock id={t.id} accent={accent} />
          </Tile>
        ))}
      </Section>

      <Section title="Mode" hint={light ? "For the Tracker and Pulse themes." : "Black or white version of the same design."} dim={light}>
        {MODES.map(m => (
          <Tile key={m.id} on={s.mode === m.id} onPick={() => set("mode", m.id)} label={m.label} desc={m.id === "dark" ? "Dark background, light text" : "White background, dark text"} wide>
            <div className={`mk-mode ${m.id}`}>
              <ThemeMock id={s.theme === "pulse" ? "pulse" : "track"} accent={accent} />
            </div>
          </Tile>
        ))}
      </Section>

      <Section title="Glass effect" hint="Frosted, see-through cards over a soft colourful background.">
        {GLASS.map(gl => (
          <Tile key={gl.id} on={s.glass === gl.id} onPick={() => set("glass", gl.id)} label={gl.label}
            desc={gl.id === "on" ? `Transparency ${s.glassAlpha}%` : "Solid cards"} wide>
            <div className={`st-glassprev${gl.id === "on" ? " on" : ""}`} style={{ "--a": accent, "--ga": gl.id === "on" ? 1 - s.glassAlpha / 100 : 1 }}>
              <i /><i /><i />
              <div className="st-glasscard"><b>Glass</b><span /><span /></div>
            </div>
          </Tile>
        ))}
        {s.glass === "on" && (
          <div className="st-slider">
            <label htmlFor="glass-alpha">Transparency</label>
            <input id="glass-alpha" type="range" min="0" max="100" step="1" value={s.glassAlpha} onChange={e => set("glassAlpha", +e.target.value)} />
            <b>{s.glassAlpha}%</b>
            <small>0 = solid · 100 = fully clear</small>
          </div>
        )}
        {s.glass === "on" && GLASS_BGS.map(g => (
          <Tile key={g.id} on={s.glassBg === g.id} onPick={() => set("glassBg", g.id)} label={g.label} desc={g.id === "plain" ? "No colour" : "Background"}>
            <div className="st-gbg" style={Object.fromEntries([0, 1, 2, 3].map(i => [`--c${i + 1}`, !g.c[i] ? "transparent" : g.c[i] === "A" ? accent : g.c[i]]))} />
          </Tile>
        ))}
      </Section>

      <Section title="Accent colour" hint="Default keeps the usual colours. Any other colour paints the whole app, charts included, in shades of it.">
        {ACCENTS.map(a => (
          <Tile key={a.id} on={s.accent === a.id} onPick={() => set("accent", a.id)} label={a.label} desc={a.multi ? "Multi-colour" : a.custom ? s.custom.toUpperCase() : undefined}>
            <div className="st-acc" style={{ "--a": a.custom ? s.custom : a.color }}>
              {a.custom
                ? <label className="st-picker" onClick={e => e.stopPropagation()} title="Pick any colour">
                    <input type="color" value={s.custom} onChange={e => { set("custom", e.target.value); set("accent", "custom"); }} />
                    <Icon name="palette" size={18} />
                  </label>
                : <i className={a.multi ? "multi" : ""} />}
              <span><u />Dashboard</span>
            </div>
          </Tile>
        ))}
      </Section>

      <Section title="Ring style" hint={light ? "Used by the dark themes." : "The three rings at the top of the dashboard."} dim={light}>
        {RINGS.map(r => (
          <Tile key={r.id} on={s.ring === r.id} onPick={() => set("ring", r.id)} label={r.label}>
            <div className="st-ring"><Ring preview kind={r.id} pct={72} color={K.c.green} value={72} unit="%" /></div>
          </Tile>
        ))}
      </Section>

      <Section title="Moisture effect" hint={light ? "Used by the dark themes." : "The particle visual for garden moisture."} dim={light}>
        {ORBS.map(o => (
          <Tile key={o.id} on={s.orb === o.id} onPick={() => set("orb", o.id)} label={o.label}>
            <div className="st-orb"><ParticleOrb style={o.id} color={accent} density={0.35} still={still} light={white} /></div>
          </Tile>
        ))}
      </Section>

      <Section title="Bar style" hint={light ? "Used by the dark themes." : "Moisture zones and the comparison bars."} dim={light}>
        {BARS.map(b => (
          <Tile key={b.id} on={s.bars === b.id} onPick={() => set("bars", b.id)} label={b.label}>
            <div className="st-bars">
              {[66, 38, 18].map((w, i) => <Bar key={i} kind={b.id} width={w} color={[K.state.good, K.state.wet, K.state.dry][i]} />)}
            </div>
          </Tile>
        ))}
      </Section>

      <Section title="Gauge style" hint={light ? "Used by the dark themes." : "The soil pH gauge."} dim={light}>
        {GAUGES.map(g => (
          <Tile key={g.id} on={s.gauge === g.id} onPick={() => set("gauge", g.id)} label={g.label}>
            <div className="st-gauge"><Gauge kind={g.id} value={6.4} min={4} max={9} stops={K.phStops} title="pH" big="6.4" lo="4" hi="9" sub="" /></div>
          </Tile>
        ))}
      </Section>

      <Section title="Animations" hint="Turn off to keep the particle effects still and save battery.">
        {MOTION.map(m => (
          <Tile key={m.id} on={s.motion === m.id} onPick={() => set("motion", m.id)} label={m.label} desc={m.id === "on" ? "Particles drift and twinkle" : "Everything stays still"}>
            <div className="st-orb small"><ParticleOrb style="sphere" color={accent} density={0.25} still={m.id === "off"} light={white} /></div>
          </Tile>
        ))}
      </Section>
    </div>
  );
}
