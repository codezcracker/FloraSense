import Icon from "./icons.jsx";
import ParticleOrb from "./ParticleOrb.jsx";
import { Ring, Gauge, Bar } from "./TrackerDashboard.jsx";
import { THEMES, ACCENTS, RINGS, ORBS, BARS, GAUGES, MOTION } from "./settings.js";

const PH_STOPS = [[0, [255, 59, 78]], [0.25, [255, 155, 26]], [0.4, [62, 224, 127]], [0.6, [62, 224, 127]], [0.8, [255, 208, 0]], [1, [154, 108, 255]]];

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

export default function SettingsPage({ settings: s, set, reset }) {
  const accent = ACCENTS.find(a => a.id === s.accent)?.color ?? "#3ee07f";
  const light = s.theme === "classic";
  const still = s.motion === "off";

  return (
    <div className="content settings">
      <div className="st-top">
        <div>
          <h2>Settings</h2>
          <p>Choose how FloraSense looks. Changes apply everywhere right away and are saved in this browser.</p>
        </div>
        <button className="st-reset" onClick={reset}><Icon name="arrow" size={14} style={{ transform: "rotate(180deg)" }} />Reset to default</button>
      </div>

      <Section title="Theme" hint="Picking a theme also sets its matching effect, bars and gauge. You can change those below.">
        {THEMES.map(t => (
          <Tile key={t.id} on={s.theme === t.id} onPick={() => set("theme", t.id)} label={t.label} desc={t.desc} wide>
            <ThemeMock id={t.id} accent={accent} />
          </Tile>
        ))}
      </Section>

      <Section title="Accent colour" hint={light ? "Used by the dark themes." : "Glows, borders and highlights."} dim={light}>
        {ACCENTS.map(a => (
          <Tile key={a.id} on={s.accent === a.id} onPick={() => set("accent", a.id)} label={a.label}>
            <div className="st-acc" style={{ "--a": a.color }}>
              <i />
              <span><u />Dashboard</span>
            </div>
          </Tile>
        ))}
      </Section>

      <Section title="Ring style" hint={light ? "Used by the dark themes." : "The three rings at the top of the dashboard."} dim={light}>
        {RINGS.map(r => (
          <Tile key={r.id} on={s.ring === r.id} onPick={() => set("ring", r.id)} label={r.label}>
            <div className="st-ring"><Ring preview kind={r.id} pct={72} color={accent} value={72} unit="%" /></div>
          </Tile>
        ))}
      </Section>

      <Section title="Moisture effect" hint={light ? "Used by the dark themes." : "The particle visual for garden moisture."} dim={light}>
        {ORBS.map(o => (
          <Tile key={o.id} on={s.orb === o.id} onPick={() => set("orb", o.id)} label={o.label}>
            <div className="st-orb"><ParticleOrb style={o.id} color={accent} density={0.35} still={still} /></div>
          </Tile>
        ))}
      </Section>

      <Section title="Bar style" hint={light ? "Used by the dark themes." : "Moisture zones and the comparison bars."} dim={light}>
        {BARS.map(b => (
          <Tile key={b.id} on={s.bars === b.id} onPick={() => set("bars", b.id)} label={b.label}>
            <div className="st-bars">
              {[66, 38, 18].map((w, i) => <Bar key={i} kind={b.id} width={w} color={[accent, "#1a9bf0", "#ff9b1a"][i]} />)}
            </div>
          </Tile>
        ))}
      </Section>

      <Section title="Gauge style" hint={light ? "Used by the dark themes." : "The soil pH gauge."} dim={light}>
        {GAUGES.map(g => (
          <Tile key={g.id} on={s.gauge === g.id} onPick={() => set("gauge", g.id)} label={g.label}>
            <div className="st-gauge"><Gauge kind={g.id} value={6.4} min={4} max={9} stops={PH_STOPS} title="pH" big="6.4" lo="4" hi="9" sub="" /></div>
          </Tile>
        ))}
      </Section>

      <Section title="Animations" hint="Turn off to keep the particle effects still and save battery.">
        {MOTION.map(m => (
          <Tile key={m.id} on={s.motion === m.id} onPick={() => set("motion", m.id)} label={m.label} desc={m.id === "on" ? "Particles drift and twinkle" : "Everything stays still"}>
            <div className="st-orb small"><ParticleOrb style="sphere" color={accent} density={0.25} still={m.id === "off"} /></div>
          </Tile>
        ))}
      </Section>
    </div>
  );
}
