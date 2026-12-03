/** @jsxImportSource @/lib/sites/web/html */
/** @jsxRuntime automatic */
// What only the site's owner sees on its pages (signed in to janki as
// SITES_OWNER, on janki's own host): a thin bar to switch between the
// published copy and the doc's current draft and to publish it, an Edit button
// on each copy section, and links from each drawing, pin and post to where it
// is made. Visitors get none of it: every piece renders nothing without an
// OwnerView, and the owner's script and styles are only linked when there is one.
import type { SectionKey } from './sections'

export interface OwnTo {
  href: string
  label: string
  /** A Scatterbrain item: owner.js marks it opened first, so the work opens at it. */
  item?: { workId: string; id: string }
  /** A Sketch slot: owner.js opens its drawing, making one at the slot's aspect if it has none. */
  draw?: string
}

export interface OwnerView {
  draft: boolean
  /** The copy site of this page's language (cc, cc-no): where Edit and Publish go. */
  copySite: string
  doc: { id: string; title: string; workId: string | null; rev: number; publishedAt: string } | null
  /** The draft's text differs from the published rev. */
  draftDiffers: boolean
  publishedHref: string
  draftHref: string
  slots: ReadonlyMap<string, OwnTo>
  gallery: ReadonlyMap<string, OwnTo>
  posts: ReadonlyMap<string, OwnTo>
  /** The page's layout (blocks.ts): where it is edited, and how its draft stands. */
  layout?: { editorHref: string; rev: number | null; differs: boolean }
  /** Shown inside the layout editor's preview: blocks are marked so a click selects one there. */
  editing?: boolean
}

const when = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Oslo' }).format(new Date(iso))

export function OwnerBar({ own }: { own?: OwnerView }) {
  if (!own) return null
  const { doc } = own
  return (
    <div className={own.editing ? 'own-bar own-bar-embedded' : 'own-bar'} role="region" aria-label="Site owner" data-own-site={own.copySite} data-own-doc={doc?.id}>
      <span className="own-name">
        <b>janki</b> · {own.copySite}
      </span>
      <span className="own-toggle" role="group" aria-label="Show">
        <a href={own.publishedHref} aria-current={own.draft ? undefined : 'page'}>
          Published
        </a>
        <a href={own.draftHref} aria-current={own.draft ? 'page' : undefined}>
          Draft
        </a>
      </span>
      {doc ? (
        <span className="own-doc">
          <OwnLink to={{ href: doc.workId ? `/scatterbrain/${doc.workId}` : '/scatterbrain', label: `“${doc.title}”`, item: doc.workId ? { workId: doc.workId, id: doc.id } : undefined }} bare />
          {` rev ${doc.rev}, ${when(doc.publishedAt)}`}
          {own.draftDiffers ? <span className="own-changed"> · the draft has changes</span> : <span> · the draft is the same</span>}
        </span>
      ) : (
        <span className="own-doc">Nothing published to {own.copySite}: the page shows its built-in text. Publish a doc from a project’s Docs first.</span>
      )}
      {doc && (
        <button type="button" className="own-publish" data-own-publish="">
          Publish rev {doc.rev + 1}
        </button>
      )}
      {own.layout && (
        <span className="own-layout">
          <a href={own.layout.editorHref}>Edit layout</a>
          {own.layout.rev ? ` · layout rev ${own.layout.rev}` : ' · built-in layout'}
          {own.layout.differs && <span className="own-changed"> · the layout draft has changes</span>}
        </span>
      )}
      <span className="own-msg" role="status" />
    </div>
  )
}

/** Edit for one copy section; owner.js opens its Markdown in place. Needs a published doc to save into. */
export function OwnEdit({ own, section }: { own?: OwnerView; section: SectionKey }) {
  if (!own?.doc) return null
  return (
    <div className="own-edit-row">
      <button type="button" className="own-edit" data-own-section={section}>
        Edit
      </button>
    </div>
  )
}

/** A link to where something on the page is made (Sketch, Porcupin, Scatterbrain). */
export function OwnLink({ to, bare = false }: { to?: OwnTo; bare?: boolean }) {
  if (!to) return null
  const a = (
    <a className="own-link" href={to.href} data-own-work={to.item?.workId} data-own-item={to.item?.id} data-own-draw={to.draw}>
      {to.label}
    </a>
  )
  return bare ? a : <span className="own-source">{a}</span>
}

/** The owner's styles: a bar of its own, in janki's plain sans, apart from the site's look. */
export const OWNER_CSS = `
.own-bar{position:sticky;top:0;z-index:50;display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;padding:6px 16px;background:#1d1d1b;color:#f4f3ee;font:13px/1.4 system-ui,sans-serif}
.own-bar a{color:#f4f3ee}
.own-bar a:hover{color:#ffd27a}
.own-toggle{display:inline-flex;border:1px solid #6b6a64;border-radius:999px;overflow:hidden}
.own-toggle a{padding:1px 10px;text-decoration:none}
.own-toggle a[aria-current='page']{background:#f4f3ee;color:#1d1d1b}
.own-changed{color:#ffd27a}
.own-bar button,.own-panel button{font:inherit;font-size:13px;border-radius:6px;padding:2px 10px;cursor:pointer;border:1px solid #6b6a64;background:#f4f3ee;color:#1d1d1b}
.own-bar button:disabled,.own-panel button:disabled{opacity:.5;cursor:default}
.own-msg{color:#ffd27a}
.own-edit-row{font:13px/1.4 system-ui,sans-serif;margin:0 0 8px}
.own-edit{font:inherit;font-size:12px;border:1px dashed var(--muted);border-radius:6px;background:transparent;color:var(--muted);padding:1px 10px;cursor:pointer}
.own-edit:hover{color:var(--accent);border-color:var(--accent)}
.own-source{display:block;margin-top:4px;font:12px/1.4 system-ui,sans-serif}
.own-link{color:var(--muted)}
.own-slot{position:relative}
.own-slot>.own-source{position:absolute;right:6px;bottom:6px;margin:0;padding:1px 8px;border-radius:6px;background:var(--paper);opacity:.9}
.own-panel{font:13px/1.4 system-ui,sans-serif;margin:0 0 16px;padding:10px;border:1px dashed var(--muted);border-radius:8px;background:var(--soft);color:var(--ink)}
.own-panel textarea{display:block;width:100%;min-height:12em;box-sizing:border-box;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;padding:8px;border:1px solid var(--dash);border-radius:6px;background:var(--paper);color:var(--ink)}
.own-panel-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px}
.own-panel-note{color:var(--muted)}
.own-panel-error{color:var(--accent)}
.own-bar-embedded{display:none}
.own-block{position:relative;cursor:pointer;outline-offset:6px;border-radius:4px}
.own-block:hover{outline:2px dashed var(--dash)}
.own-block.own-selected{outline:2px solid var(--accent)}
.own-missing{font:13px/1.4 system-ui,sans-serif;padding:24px 12px;border:2px dashed var(--accent);border-radius:8px;color:var(--accent);text-align:center}
`
