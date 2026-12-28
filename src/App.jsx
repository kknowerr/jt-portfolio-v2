import { useEffect, useState } from 'react'
import {
  ArrowUpRight, ChevronRight, CircuitBoard, Database, Gamepad2, Keyboard,
  Mail, Moon, Music2, Satellite, ShieldCheck, SquareTerminal, Sun, Swords, Workflow,
} from 'lucide-react'
import NetworkMap from './NetworkMap'
import useConnection from './useConnection'
import LinkTerminal from './LinkTerminal'

const showIntro = !location.hash && !window.matchMedia('(prefers-reduced-motion: reduce)').matches

const PROJECTS = [
  {
    id: 'treadline',
    icon: Gamepad2,
    title: 'Treadline Armored Arena',
    desc: 'A two-player browser tank game built with a friend. Pick from seven tanks, duel over WebSockets, and buy upgrades between rounds. The desktop launcher lets either player host.',
    tags: 'javascript · node.js · websockets · cloudflare tunnel',
    links: [
      { label: 'Play Treadline', href: 'https://play.trevinnovations.com/' },
      { label: 'Source & hosting', href: 'https://github.com/kknowerr/treadline-armored-arena#host-on-a-desktop' },
    ],
  },
  {
    id: 'codex-context',
    icon: SquareTerminal,
    title: 'Codex Context',
    desc: 'A macOS menu bar app for checking live Codex context usage, session tokens, and rate-limit resets when available. It reads local Codex activity and keeps chat data on your Mac.',
    tags: 'swift · appkit · macos',
    links: [
      { label: 'Download', href: 'https://github.com/kknowerr/codex-context/releases/latest' },
      { label: 'Source', href: 'https://github.com/kknowerr/codex-context' },
    ],
  },
  {
    id: 'jacobs-jam',
    icon: Music2,
    title: 'Jacobs Jam',
    desc: 'A Discord /jam command that starts a Spotify Jam on a Mac and shares the invite by direct message. Only the configured owner can trigger the Swift helper, which controls Spotify.',
    tags: 'swift · macos · discord · spotify',
    links: [
      { label: 'Jacobs Jam source', href: 'https://github.com/kknowerr/jacobs-jam' },
    ],
  },
  {
    id: 'eaglesat',
    icon: Satellite,
    title: 'EagleSat Project Board',
    desc: 'Self-hosted OpenProject workspace for the EagleSat CubeSat team: team tickets, sub-team boards, and invited contributors. Open to view. Create an account to contribute.',
    tags: 'openproject · docker · cloudflare tunnel · self-hosted',
    links: [
      { label: 'View board', href: 'https://projects.trevinnovations.com/projects/eaglesat' },
      { label: 'Request an account', href: 'https://projects.trevinnovations.com/account/register' },
    ],
  },
  {
    id: 'warhammer',
    icon: Swords,
    title: 'Warhammer 40K Games Tracker',
    desc: 'React app for logging games, tracking army performance, and recording results across sessions. In progress.',
    tags: 'react · in-progress',
  },
  {
    id: 'typing',
    icon: Keyboard,
    title: 'Typing Helper App',
    desc: 'React-based typing assistant. In progress.',
    tags: 'react · in-progress',
  },
  {
    id: 'survey',
    icon: Workflow,
    title: 'SurveyMonkey REST API Automation',
    desc: 'Python integration with token auth that replaced a manual reporting workflow. Removed 30+ hours of data entry.',
    tags: 'python · rest · automation',
  },
  {
    id: 'notary',
    icon: Database,
    title: 'Notary2Pro User-Data API & DB Consolidation',
    desc: 'Designed the API and merged scattered company databases into one production system.',
    tags: 'api · databases · php',
  },
  {
    id: 'nfc',
    icon: CircuitBoard,
    title: 'NFC Business-Card PCB',
    desc: 'Designed and fabricated a working NFC contact card in Flux.ai, schematic to board.',
    tags: 'hardware · pcb · flux.ai',
  },
  {
    id: 'cyberpatriot',
    icon: ShieldCheck,
    title: 'CyberPatriot — 2nd Place Regional',
    desc: 'Hardened Windows and Linux images under competition time pressure.',
    tags: 'security · hardening',
  },
]

const CURRENTLY = [
  'Youth Council Director / Web Designer, REACH North Phoenix Coalition',
  'Desktop Support Technician, ERAU',
  'Eagle Eye OSINT Club',
  'EagleSat — Quality Assurance',
]

const SKILLS = [
  { label: 'Languages',  value: 'Python, Java, PHP, JavaScript, Lua, C' },
  { label: 'Systems',    value: 'Windows, Linux, macOS, command line' },
  { label: 'Networking', value: 'Subnetting, routing, Cisco IOS fundamentals' },
  { label: 'Dev & Ops',  value: 'API design, databases, Bash, WordPress, LearnDash, WooCommerce' },
  { label: 'Hardware',   value: 'Build, repair, upgrade, refurbish' },
]

const CERTS = [
  'CompTIA A+ Core 1',
  'Microsoft Technology Associate — Mobility and Device Fundamentals',
  'Certified in Software and App Design (Arizona CTE Quality Commission)',
  'Certified in Java (Pearson)',
  'TestOut Cisco IOS',
  'TestOut PC Pro / Sec+',
]

function useTheme() {
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('theme')
      if (saved === 'light' || saved === 'dark') return saved
      return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
    } catch { return 'dark' }
  })
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'light') root.setAttribute('data-theme', 'light')
    else root.removeAttribute('data-theme')
    try { localStorage.setItem('theme', theme) } catch { /* private mode */ }
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f3efe6' : '#101110')
  }, [theme])
  return [theme, () => setTheme((t) => (t === 'light' ? 'dark' : 'light'))]
}

const phoenixTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Phoenix', timeStyle: 'medium',
})

function Clock() {
  const [time, setTime] = useState(() => phoenixTime.format())
  useEffect(() => {
    const interval = setInterval(() => setTime(phoenixTime.format()), 1000)
    return () => clearInterval(interval)
  }, [])
  return <span className="clock">MST <time>{time}</time></span>
}

function projectFromHash() {
  return PROJECTS.find(project => '#' + project.id === window.location.hash) || PROJECTS[0]
}

function Work() {
  const [selected, setSelected] = useState(projectFromHash)
  useEffect(() => {
    function onHashChange() {
      const project = projectFromHash()
      if (window.location.hash === '#' + project.id) setSelected(project)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  return (
    <section id="work">
      <h2>Selected work</h2>
      <div className="directory">
        {PROJECTS.map((project, index) => {
          const active = project === selected
          const Icon = project.icon
          return (
            <div className="entry" key={project.id}>
              <button
                id={project.id}
                aria-pressed={active}
                onClick={event => {
                  setSelected(project)
                  history.replaceState(null, '', '#' + project.id)
                  const button = event.currentTarget
                  if (window.matchMedia('(max-width: 760px)').matches) {
                    requestAnimationFrame(() => button.scrollIntoView({ block: 'start' }))
                  }
                }}
              >
                <Icon size={18} />
                {project.title}
                <ChevronRight size={16} />
              </button>
              {active && (
                <article aria-label={project.title}>
                  <div className="record">
                    <Icon size={38} strokeWidth={1.4} />
                    <span>Project {String(index + 1).padStart(2, '0')} / {String(PROJECTS.length).padStart(2, '0')}</span>
                  </div>
                  <h3>{project.title}</h3>
                  <p>{project.desc}</p>
                  <div className="stack">{project.tags}</div>
                  {project.links && <div className="actions">
                    {project.links.map(link => (
                      <a href={link.href} key={link.href} target="_blank" rel="noopener noreferrer">
                        {link.label} <ArrowUpRight size={16} />
                      </a>
                    ))}
                  </div>}
                </article>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

export default function App() {
  const [theme, toggleTheme] = useTheme()
  const [expanded, setExpanded] = useState(false)
  const connection = useConnection(expanded === 'traffic')
  return (
    <div className="shell" id="top">
      {showIntro && <LinkTerminal theme={theme} connection={connection} />}
      <header>
        <a href="#top" aria-label="Back to top">
          <img src={'/tiv-logo-' + theme + '.png'} alt="TIV" width="50" height="40" />
        </a>
        <nav aria-label="Sections">
          <a href="#work">Work</a>
          <a href="#profile">Profile</a>
          <a href="#contact">Contact</a>
        </nav>
        <Clock />
        <button className="theme" onClick={toggleTheme} aria-label="Light mode" aria-pressed={theme === 'light'}>
          {theme === 'light' ? <Moon size={18} /> : <Sun size={19} />}
        </button>
      </header>
      <main>
        <div className="hero">
          <div className="intro">
            <div className="prompt">jacob@trevinnovations <span>~ $</span> whoami</div>
            <h1>Jacob A. Trevino</h1>
            <div className="roles">Technician. Developer. Automator.</div>
            <p>Studying Cyber Intelligence &amp; Security at Embry‑Riddle Aeronautical University, class of 2029.</p>
            <nav aria-label="Connect">
              <a href="https://github.com/kknowerr">GitHub <ArrowUpRight /></a>
              <a href="https://www.linkedin.com/in/jacob-trevino-0081a3233/">LinkedIn <ArrowUpRight /></a>
              <a href="mailto:jacobatrevino@gmail.com">Email <Mail /></a>
            </nav>
          </div>
          <NetworkMap theme={theme} connection={connection} expanded={expanded} onExpand={setExpanded} />
        </div>
        <Work />
        <section id="profile">
          <h2>Profile</h2>
          <div className="columns">
            <div><h3>Currently</h3><ul>{CURRENTLY.map(item => <li key={item}>{item}</li>)}</ul></div>
            <div><h3>Skills</h3><dl>{SKILLS.map(skill => (
              <div key={skill.label}><dt>{skill.label}</dt><dd>{skill.value}</dd></div>
            ))}</dl></div>
            <div><h3>Certifications</h3><ul>{CERTS.map(item => <li key={item}>{item}</li>)}</ul></div>
          </div>
        </section>
      </main>
      <footer id="contact">
        <h2>Contact</h2>
        <nav aria-label="Contact">
          <a href="mailto:jacobatrevino@gmail.com">jacobatrevino@gmail.com <Mail size={17} /></a>
          <a href="tel:+14809380202">(480) 938-0202</a>
          <a href="#top">Back to top ↑</a>
        </nav>
      </footer>
    </div>
  )
}
