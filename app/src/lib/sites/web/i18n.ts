// The page's language: English or Norwegian (bokmål), and the page's fixed
// words in each (the copy doc covers the rest). Ported from cliffordcoulter.com's
// src/i18n.ts. There the language was React state; here each language has its
// own address (/ and /no), and clientJs.ts keeps the old behaviour of the first
// visit following the browser and a choice being remembered.

export type Lang = 'en' | 'no'

export const isLang = (v: unknown): v is Lang => v === 'en' || v === 'no'

/** The lang attribute: bokmål for screen readers and hyphenation. */
export const htmlLang = (l: Lang) => (l === 'no' ? 'nb' : 'en')

const en = {
  hello: 'hello, I’m',
  cvOnRequest: 'CV on request',
  cvSubject: 'CV request',
  about: 'About',
  aboutNote: 'the short version',
  whatIDo: 'What I do',
  projects: 'Projects',
  projectsNote: 'things I built and use',
  comingSoon: 'coming soon',
  sketches: 'Sketches',
  sketchesNote: 'drawn in janki’s Sketch app',
  sketchesEmpty: 'Sketches coming. The pencil is out.',
  writing: 'Writing',
  writingNote: 'notes, now and then',
  allWriting: 'All writing',
  updated: 'updated',
  minRead: (n: number) => `${n} min read`,
  playOnYouTube: 'Play on YouTube',
  opensNewTab: 'opens in a new tab',
  freelance: 'Freelance',
  howItWorks: 'How it works',
  pricing: 'Pricing',
  email: 'email',
  contact: 'Contact',
  sayHello: 'Say hello:',
  codeOn: 'Code on',
  orange: 'Orange',
  orangePage: 'Orange page',
  language: 'Language',
  notFound: 'Page not found',
  notFoundNote: 'This page wandered off, or never was.',
  backHome: 'Back to the front page',
}

const no: typeof en = {
  hello: 'hei, jeg er',
  cvOnRequest: 'CV på forespørsel',
  cvSubject: 'Forespørsel om CV',
  about: 'Om meg',
  aboutNote: 'kortversjonen',
  whatIDo: 'Dette gjør jeg',
  projects: 'Prosjekter',
  projectsNote: 'ting jeg har laget og bruker',
  comingSoon: 'kommer snart',
  sketches: 'Skisser',
  sketchesNote: 'tegnet i Sketch-appen i janki',
  sketchesEmpty: 'Skissene kommer. Blyanten er fremme.',
  writing: 'Tekster',
  writingNote: 'notater, nå og da',
  allWriting: 'Alle tekster',
  updated: 'oppdatert',
  minRead: (n: number) => `${n} min lesing`,
  playOnYouTube: 'Spill av på YouTube',
  opensNewTab: 'åpnes i ny fane',
  freelance: 'Frilans',
  howItWorks: 'Slik fungerer det',
  pricing: 'Priser',
  email: 'e-post',
  contact: 'Kontakt',
  sayHello: 'Si hei:',
  codeOn: 'Koden ligger på',
  orange: 'Oransje',
  orangePage: 'Oransje side',
  language: 'Språk',
  notFound: 'Fant ikke siden',
  notFoundNote: 'Denne siden har vandret bort, eller har aldri funnes.',
  backHome: 'Tilbake til forsiden',
}

export type Ui = typeof en

export const ui: Record<Lang, Ui> = { en, no }
