/** @jsxImportSource @/lib/sites/web/html */
/** @jsxRuntime automatic */
// The 404 page, ported from cliffordcoulter.com's src/NotFound.tsx.
import { Art, type ArtLike } from './Art'
import { Footer, TopBar } from './Chrome'
import { ui, type Lang } from './i18n'
import { OwnerBar, type OwnerView } from './Owner'
import { homePath, type Where } from './where'

export function NotFound({ w, lang, art, year, own }: { w: Where; lang: Lang; art: ArtLike; year: number; own?: OwnerView }) {
  const t = ui[lang]
  return (
    <>
      <OwnerBar own={own} />
      <TopBar w={w} lang={lang} t={t} />
      <main className="wrap lost">
        <Art art={art} w={w} className="lost-art" />
        <h1>{t.notFound}</h1>
        <p className="hand gentle">{t.notFoundNote}</p>
        <p>
          <a className="btn" href={homePath(w, lang)}>
            {t.backHome}
          </a>
        </p>
      </main>
      <Footer year={year} />
    </>
  )
}
