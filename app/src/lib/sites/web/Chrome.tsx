/** @jsxImportSource @/lib/sites/web/html */
/** @jsxRuntime automatic */
// The top bar and footer, ported from cliffordcoulter.com's src/Chrome.tsx.
// EN / NO are links to the front page in each language (clientJs.ts remembers
// the choice); the orange switch is wired up by clientJs.ts as before.
import { EMAIL, GITHUB } from './content'
import type { Lang, Ui } from './i18n'
import { homePath, type Where } from './where'

const LANGS: { lang: Lang; label: string; name: string }[] = [
  { lang: 'en', label: 'EN', name: 'English' },
  { lang: 'no', label: 'NO', name: 'Norsk' },
]

/** The orange switch from the old page: flips the whole site orange. */
function OrangeToggle({ t }: { t: Ui }) {
  return (
    <label className="toggle" title={t.orange}>
      <input type="checkbox" />
      <span className="track" aria-hidden="true" />
      <span className="sr-only">{t.orangePage}</span>
    </label>
  )
}

function LangSwitch({ w, lang, t }: { w: Where; lang: Lang; t: Ui }) {
  return (
    <span className="lang" role="group" aria-label={t.language}>
      {LANGS.map((l) => (
        <a
          href={homePath(w, l.lang)}
          hrefLang={l.lang === 'no' ? 'nb' : 'en'}
          lang={l.lang === 'no' ? 'nb' : 'en'}
          aria-current={lang === l.lang ? 'page' : undefined}
          title={l.name}
          data-lang-choice={l.lang}
        >
          {l.label}
        </a>
      ))}
    </span>
  )
}

/** On the front page the section links stay on it; on any other page they go to the front page of its language. */
export function TopBar({ w, lang, t, front = false }: { w: Where; lang: Lang; t: Ui; front?: boolean }) {
  const home = homePath(w, lang)
  const to = (hash: string) => (front ? `#${hash}` : `${home}#${hash}`)
  return (
    <header className="topbar wrap">
      <a className="wordmark" href={home}>
        Clifford <span className="coulter">Coulter</span>
      </a>
      <nav className="topnav">
        <a href={to('projects')}>{t.projects}</a>
        <a href={to('freelance')}>{t.freelance}</a>
        <a href={to('contact')}>{t.contact}</a>
        <LangSwitch w={w} lang={lang} t={t} />
        <OrangeToggle t={t} />
      </nav>
    </header>
  )
}

export function Footer({ year }: { year: number }) {
  return (
    <footer className="footer wrap">
      <div className="rule" />
      <div className="footer-row">
        <span>© {year} Clifford Coulter · Oslo</span>
        <span className="footer-links">
          <a href={`mailto:${EMAIL}`}>{EMAIL}</a>
          <a href={GITHUB}>GitHub</a>
        </span>
      </div>
    </footer>
  )
}
