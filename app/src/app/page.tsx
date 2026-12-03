import type { Metadata } from 'next'
import AppGrid, { type AppTile } from '@/components/AppGrid'
import HomeCapture from '@/components/home/HomeCapture'
import { auth } from '@/auth'
import { imageSrc } from '@/lib/porcupin/types'
import { currentWork } from '@/lib/scatterbrain/store'
import { db } from '@/db'
import { homeTiles, type HomeTileRow } from '@/db/schema/janki'
import { eq } from 'drizzle-orm'
import { cookies } from 'next/headers'
import { THEME_COOKIE, parsePrefs, themeFor } from '@/themes/list'

export const metadata: Metadata = { title: 'Home' }

/** "Business books · Your Co" when BOKKI_BUSINESS_NAME is set in .env.local. */
function withBusiness(what: string): string {
  const name = process.env.BOKKI_BUSINESS_NAME
  return name ? `${what} · ${name}` : what
}

const APPS: AppTile[] = [
  {
    href: '/quilt/org',
    title: 'Focus',
    subtitle: 'Notes, by horizon',
    description:
      'Your notes in rings around today — this week, this month, this year, goals, periphery. Drag to place and it stays placed. Double-click opens the note.',
    glyph: '🎯',
    tile: 'from-amber-300 to-orange-500',
  },
  {
    href: '/srs',
    title: 'SRS',
    subtitle: 'Spaced repetition',
    description:
      'Study flashcard decks with FSRS-4.5 scheduling, LaTeX rendering, Claude-powered card generation, and CSV import.',
    glyph: '🧠',
    tile: 'from-indigo-400 to-indigo-700',
  },
  {
    href: '/banki',
    title: 'Banki',
    subtitle: 'Bookkeeping',
    description:
      'Import TD and PC Financial statements, deduplicated across overlapping exports, and posted to a double-entry general ledger with a trial balance and statement reconciliation.',
    glyph: '$',
    tile: 'from-green-400 to-green-700',
  },
  {
    href: '/bokki',
    title: 'Bokki',
    subtitle: withBusiness('Business books'),
    description:
      'Bookkeeping for the enkeltpersonforetak: key in expenses and sales with photos of the receipts, posted double-entry to an NS 4102 chart of accounts, with income statement, balance sheet and the MVA threshold.',
    glyph: 'kr',
    tile: 'from-red-400 to-red-700',
  },
  {
    href: '/porcupin',
    title: 'Porcupin',
    subtitle: 'Photo board',
    description:
      'Drop in photos, paste images, links or YouTube videos from the web, and sort them into projects. Search everything, add titles and descriptions, and link a photo to a Focus or Quilt node.',
    glyph: '🦔',
    tile: 'from-amber-500 to-stone-700',
  },
  {
    href: '/org',
    title: 'Org',
    subtitle: 'Notes, as files',
    description:
      'All your org notes without the graph: search every title and line, edit any note as org text, and see what links to it and what it links to. A clicked link opens beside the note.',
    glyph: '☰',
    tile: 'from-teal-400 to-teal-700',
  },
  {
    href: '/sketch',
    title: 'Sketch',
    subtitle: 'Drawings',
    description:
      'Draw with the Apple Pencil on the iPad, or a mouse anywhere: freehand ink with pressure, shapes, arrows, text and pasted pictures on an endless canvas. Saves as you draw, and each drawing has an image link to use elsewhere in janki.',
    glyph: '✏️',
    tile: 'from-fuchsia-400 to-purple-700',
  },
  {
    href: '/site/cc',
    title: 'Site',
    subtitle: 'cliffordcoulter.com',
    description:
      'Your public homepage, as visitors see it, with an edit bar on top: change any section in place, switch between draft and published, and publish straight to cliffordcoulter.com. Edit layout there arranges the page: drag sections, put a drawing beside one, add Porcupin pictures and boards.',
    glyph: '🌐',
    tile: 'from-emerald-400 to-emerald-700',
  },
  {
    href: '/joblowski',
    title: 'Joblowski',
    subtitle: 'Job search',
    description:
      'Search Norwegian, European and remote job sources in one place and get alerts for new matches. Track every application, and keep résumé and cover letter versions that export to PDF.',
    glyph: '💼',
    tile: 'from-sky-400 to-sky-700',
  },
  {
    href: '/nutrilabel',
    title: 'NutriLabel',
    subtitle: withBusiness('Nutrition facts'),
    description:
      'Nutrition tables and package labels from your recipes, for Canada (bilingual Nutrition Facts) and Norway (næringsdeklarasjon): ingredients as printed on their packages or from the Canadian Nutrient File, the official rounding, and the working behind every number.',
    glyph: '🏷️',
    tile: 'from-emerald-400 to-emerald-700',
  },
  {
    href: '/next',
    title: 'Next',
    subtitle: 'What can be done now',
    description:
      'Every next action across your projects and org TODOs in one list, in the order you drag them into. Got a spare moment? Pop the top one off, and the next step of its chain takes its place.',
    glyph: '⛓️',
    tile: 'from-teal-400 to-teal-700',
  },
  {
    href: '/thinki',
    title: 'THINKi',
    subtitle: 'To · Lo · Po · So · Go',
    description:
      'A pipe for thinking, after Edward de Bono. What is on your mind waits in a hopper; drop one in and take it down the steps: where to, look around, possibilities, so what, go. CoRT tools, hats and shoes at each step, and the actions come out into Next.',
    glyph: '🪜',
    tile: 'from-red-500 to-blue-700',
  },
  {
    href: '/mail',
    title: 'Mail',
    subtitle: 'Your mailboxes',
    description:
      'Gmail or any IMAP mailbox, read here and kept in step: archive and delete here are archive and delete there. Process the inbox to zero, turning what needs doing into tasks in Next.',
    glyph: '✉️',
    tile: 'from-blue-400 to-indigo-600',
  },
  {
    href: '/reading',
    title: 'Reading',
    subtitle: 'Your reading list',
    description:
      'Things kept to read: emails sent over from Mail, PDFs, web pages, Markdown and text. A quiet reader in the type and colours you like, search through everything, and it remembers where you got to.',
    glyph: '📖',
    tile: 'from-amber-400 to-orange-600',
  },
  {
    href: '/reading/books',
    title: 'Dude Reads',
    subtitle: 'What you have read',
    description:
      'A reading log of your own: what you are reading, want to read and have read, in covers, by year and month. Find a book in Open Library or the National Library and its cover comes with it; import the list you already keep.',
    glyph: '📚',
    tile: 'from-rose-400 to-amber-600',
  },
  {
    href: '/watching',
    title: 'Dude Watches',
    subtitle: 'What you have watched',
    description:
      'Movies, series and specials: what you are watching, want to watch and have seen, in posters, by year and month. Search IMDb or paste any link (a review, a trailer, Letterboxd) and the poster comes with it; import the watch list you already keep.',
    glyph: '🎬',
    tile: 'from-violet-500 to-rose-600',
  },
  {
    href: '/listening',
    title: 'Dude Listens',
    subtitle: 'Your music, wherever it lives',
    description:
      'A music player of your own: your MP3s and FLACs, YouTube, Spotify, SoundCloud and Bandcamp links, in one library with playlists. Find songs you only know by name and hear a preview. The player sits in the header of every page, or pops out into its own window, so it plays on across apps.',
    glyph: '🎧',
    tile: 'from-emerald-500 to-sky-700',
  },
  {
    href: '/cyber',
    title: 'Cyber',
    subtitle: 'How attacks get stopped, and your own checks',
    description:
      'One map of how a managed detection and response company stops a phishing attack, played step by step and drilled from memory. The OWASP Top 10 placed on that map, and live checks of janki, your accounts and your laptop.',
    glyph: '🛡️',
    tile: 'from-sky-500 to-indigo-700',
  },
  {
    href: '/gopher',
    title: 'Gopher',
    subtitle: 'The analyst’s desk',
    description:
      'Failing, stale and unchecked security checks become cases. Claude triages each one: real or noise, why, and what to do. You decide to fix it, accept the risk or call it a false positive, and every step is logged.',
    glyph: '🐹',
    tile: 'from-amber-500 to-rose-700',
  },
  {
    href: '/wishlist',
    title: 'Wishlist',
    subtitle: 'What you want, and what to give',
    description:
      'Lists of things you want, or want to give someone in your contacts, cut into collections. Paste a link and its name, price and picture come with it; mark what has been bought and given.',
    glyph: '🎁',
    tile: 'from-rose-400 to-fuchsia-600',
  },
  {
    href: '/sheets',
    title: 'Sheets',
    subtitle: 'Spreadsheets',
    description:
      'Workbooks with formulas, formatting and many sheets, kept in janki and saved as you type. Open an Excel, LibreOffice or CSV file to bring it in; export as .xlsx, .ods or .csv to take it out.',
    glyph: '📊',
    tile: 'from-lime-400 to-emerald-700',
  },
  {
    href: '/dough',
    title: 'Dough',
    subtitle: 'Money projects',
    description:
      'Every way you are trying to make money, each with its chain of next actions and a signal of whether it is moving: applications from Joblowski, sales from Bokki, money in you type yourself.',
    glyph: '🥐',
    tile: 'from-amber-400 to-orange-700',
  },
  {
    href: '/quilt',
    title: 'Quilt Graph',
    subtitle: 'Knowledge Graph',
    description: 'Personal knowledge graph explorer. Create nodes, connect them with typed edges, explore type hierarchies, and use AI thinking tools.',
    glyph: '🕸️',
    tile: 'from-rose-400 to-rose-700',
  },
  {
    href: '/periodic-table',
    title: 'Periodic Table',
    subtitle: 'Chemistry',
    description: 'Interactive periodic table with element details, categories, and properties.',
    glyph: 'Fe',
    tile: 'from-teal-400 to-teal-700',
  },
  {
    href: '/standard-model',
    title: 'Standard Model',
    subtitle: 'Particle Physics',
    description: 'Interactive chart of the 17 fundamental particles — quarks, leptons, and force carriers.',
    glyph: '⚛️',
    tile: 'from-violet-400 to-violet-700',
  },
  {
    href: '/grapher',
    title: 'Grapher',
    subtitle: 'Math & Visualization',
    description: 'MATLAB-style 2D/3D graphing with 20 prebuilt formulas (probability + calculus) and custom expression input.',
    glyph: '📈',
    tile: 'from-emerald-400 to-emerald-700',
  },
  {
    href: '/music',
    title: 'Piano & Voice Trainer',
    subtitle: 'Music',
    description: 'Full piano keyboard with real-time pitch detection. Sing or play to match target notes, train ear training through scales, and see your pitch live on the keys.',
    glyph: '🎹',
    tile: 'from-pink-400 to-pink-700',
  },
  {
    href: '/radio',
    title: 'Radio Lab',
    subtitle: 'Amateur radio',
    description: 'Explore the Canadian amateur bands, LC resonance and antennas, and AM / FM / SSB / CW modulation, then learn Morse with a keyer and a Koch trainer.',
    glyph: '📡',
    tile: 'from-sky-400 to-sky-700',
  },
  {
    href: '/studio',
    title: 'DunderJeep Studio',
    subtitle: 'Games and kitchen toys',
    description: 'Leopardy (a quiz board players join from their phones), Babble (a two-player word game), Food Pairing Lab, Culture Club and NaNoKingORamaThon. The games are open to guests with the link.',
    glyph: '🐆',
    tile: 'from-amber-400 to-orange-700',
  },
  {
    href: '/skanki',
    title: 'Skanki',
    subtitle: 'Coming soon',
    description: 'Still to be decided.',
    image: '/icons/janki.svg',
    tile: '',
  },
]

/**
 * Scatterbrain's tile is whatever is being written now: its cover, its title,
 * and a link that lands back in it. The href stays fixed so the tile keeps its
 * place in the saved grid order when the current work changes.
 */
async function scatterbrainTile(): Promise<AppTile> {
  const session = await auth()
  const work = session?.user?.id ? await currentWork(session.user.id).catch(() => null) : null
  return {
    href: '/scatterbrain/open',
    title: 'Scatterbrain',
    subtitle: 'Writing',
    description: 'A binder for all your scattered writing: acts, chapters and scenes, a pegboard view, characters with images, and any of your notes edited as Markdown.',
    glyph: '🌀',
    tile: 'from-fuchsia-400 to-purple-700',
    // The work being written wins over the tile's own wording, and over yours.
    live: work
      ? {
          title: work.title,
          subtitle: 'Scatterbrain · current work',
          description: `${work.logline || 'Pick up where you left off.'} ${work.wordCount.toLocaleString()} words so far.`,
          ...(work.coverPinId ? { image: imageSrc(work.coverPinId, 'thumb') } : {}),
        }
      : undefined,
  }
}

/**
 * Apps kept out of the published code (personal ones) add their tile through
 * JANKI_EXTRA_APPS in .env.local: a JSON list of tiles, e.g.
 * [{"href":"/mine","title":"Mine","subtitle":"…","description":"…","glyph":"🔎","tile":"from-sky-400 to-sky-700"}].
 * "extrasUrl" (optional) is where its tile asks for { caption, badge }.
 * Its "tile" must use gradient classes the code already uses (Tailwind only builds those it finds).
 */
function extraTiles(): AppTile[] {
  try {
    const list = JSON.parse(process.env.JANKI_EXTRA_APPS || '[]')
    return Array.isArray(list)
      ? list.filter((t) => t && typeof t.href === 'string' && typeof t.title === 'string' && t.href.startsWith('/'))
        .map((t) => ({ ...t, extrasUrl: typeof t.extrasUrl === 'string' && t.extrasUrl.startsWith('/') ? t.extrasUrl : undefined }))
      : []
  } catch {
    return []
  }
}

/** Your own wording and pictures for tiles, and your placeholder tiles. */
async function yourTiles(): Promise<HomeTileRow[]> {
  const uid = (await auth())?.user?.id
  if (!uid) return []
  return db.select().from(homeTiles).where(eq(homeTiles.ownerUid, uid)).orderBy(homeTiles.createdAt).catch(() => [])
}

export default async function HomePage() {
  // Each app's latest item and waiting count come after, from /api/dashboard, so the screen never waits on them.
  const [scatterbrain, edits, jar, session] = await Promise.all([scatterbrainTile(), yourTiles(), cookies(), auth()])
  // Cassette turns the grid into a device, wider so every key fits on a screen or two.
  // On a desktop both use the whole width of the window.
  const cassette = themeFor(parsePrefs(jar.get(THEME_COOKIE)?.value), '/') === 'cassette'
  const apps = [scatterbrain, ...APPS, ...extraTiles()]
  return (
    <div className={cassette ? 'max-w-[1600px] lg:max-w-none mx-auto px-3 sm:px-6 lg:px-10 py-4 sm:py-6' : 'max-w-4xl lg:max-w-none mx-auto px-6 lg:px-10 py-10'}>
      <AppGrid lead={session?.user?.id ? <HomeCapture /> : undefined} cassette={cassette} apps={apps} edits={edits.map((e) => ({ href: e.href, title: e.title, subtitle: e.subtitle, description: e.description, glyph: e.glyph, image: e.image, tile: e.tile, link: e.link, placeholder: e.placeholder }))} />
    </div>
  )
}
