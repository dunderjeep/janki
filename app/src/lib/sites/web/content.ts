// Everything the page says, in one place: ported from cliffordcoulter.com's
// src/content.ts. Facts come from Cliff's résumé and project notes; anything in
// [TODO: ...] brackets is for Cliff to fill in.
//
// The text below is the built-in default, in English and Norwegian. The copy
// doc published to cc (English) or cc-no (Norwegian) (../SITE-COPY.md) replaces
// it section by section for that language; a section the doc lacks keeps this.

import type { SiteCopy, Text } from './parse'
import { ui, type Lang } from './i18n'

export const EMAIL = 'hello@cliffordcoulter.com'
export const GITHUB = 'https://github.com/dunderjeep'
// No CV file is published (the résumé has personal details): it is sent on request.
export const cvRequest = (lang: Lang) => `mailto:${EMAIL}?subject=${encodeURIComponent(ui[lang].cvSubject)}`

const builtInHero: { lede: Text } = {
  lede: 'I move data from where it is to where it should be, and build the tools around it: data migration, PostgreSQL and full-stack TypeScript. Based in Oslo.',
}

const builtInAbout: Text[] = [
  'I am a Canadian developer living in Oslo. I studied computer science at Queen’s University, then spent eight years at Evenica, a Microsoft partner, building e-commerce and product-information integrations on Dynamics 365 for clients including the Royal Canadian Mint.',
  'From 2023 to 2026 I taught cyber security, computing and maths at Loyalist College in Canada. In summer 2026 I designed and built a research data platform for the BorealNet project at NMBU: MinIO, dbt, PostgreSQL, Directus and a Next.js front end, documented in English and Norwegian.',
  'Alongside that I have run small food businesses, and as Black River Studio built Shopify shops and a food-safety documentation system for food producers. [TODO: one line on what you are looking for next]',
]

const builtInSkills: { title: Text; body: Text }[] = [
  {
    title: 'Data migration',
    body: 'Profiling messy legacy extracts, deciding what loads and what needs a human, and loading it so every decision can be checked again.',
  },
  {
    title: 'PostgreSQL',
    body: 'Schemas, migrations, full-text search and PostGIS; dbt models over raw and cleaned layers; plain SQL that shows its working.',
  },
  {
    title: 'Full-stack TypeScript',
    body: 'Next.js and React apps over Postgres, from the schema to the screen. Before that, e-commerce on Shopify and Dynamics 365.',
  },
  {
    title: 'IT',
    body: 'Linux, Git and the everyday tooling teams lean on. Three years teaching cyber security fundamentals.',
  },
]

export interface Project {
  slot: string
  name: Text
  line: Text
  stack?: Text
  link?: { href: string; text: Text }
}

const builtInProjects: Project[] = [
  {
    slot: 'cc/project-starcade',
    name: 'STARCADE',
    line: 'A family arcade: pixel-art games I make in Godot, from a cosy farm in Norway to a granny on the run. Plays in the browser with a keyboard or a gamepad.',
    stack: 'Godot 4 · GDScript · WebAssembly',
    link: { href: '/starcade/', text: 'Play' },
  },
  {
    slot: 'cc/project-janki',
    name: 'janki',
    line: 'A personal operating system: spaced repetition, a knowledge graph, notes, tasks and small apps that plug into one shell.',
    stack: 'Next.js · TypeScript · PostgreSQL',
    link: { href: 'https://github.com/dunderjeep/janki', text: 'GitHub' },
  },
  {
    slot: 'cc/project-joblowski',
    name: 'Joblowski',
    line: 'Job search across several sources, with alerts, an application tracker and résumé versions. Runs inside janki or on its own.',
    stack: 'Next.js · PostgreSQL / PGlite',
  },
  {
    slot: 'cc/project-nutrilabel',
    name: 'NutriLabel',
    line: 'Canadian (CFIA) and Norwegian (EU) nutrition labels from recipes. Its engine matches the original spreadsheet on every product.',
    stack: 'TypeScript · PostgreSQL / PGlite',
  },
  {
    slot: 'cc/project-specify',
    name: 'Specify migration kit',
    line: 'Audits an unseen museum-collection extract. Every finding gets a verdict (load, flag, hold, ask) and the SQL that reproduces it.',
    stack: 'Python standard library · SQL',
  },
]

// PLACEHOLDER pitch: the same copy for cliffordcoulter.com, blackriver.studio
// and dunderjeep.com until Cliff rewrites it. Not marked on the page itself.
export interface Pitch {
  headline: Text
  offers: { title: Text; items: Text[] }[]
  how: Text[]
  pricing: { size: Text; note: Text; price: Text }[]
}

const builtInPitch: Pitch = {
  headline: 'Clifford Coulter: web, data and IT help for small teams',
  offers: [
    { title: 'Web', items: ['Personal sites', 'eCommerce with Shopify and Stripe', 'Small custom apps'] },
    { title: 'Data', items: ['Database migrations and clean-ups in PostgreSQL', 'Imports', 'Reports'] },
    { title: 'IT', items: ['Computer help', 'Security check-ups', 'Getting tools to work together'] },
  ],
  how: ['A short call about what you need', 'A fixed quote, or hourly for small jobs', 'Weekly check-ins while the work runs'],
  pricing: [
    { size: 'Small', note: '~1 hr', price: '$100' },
    { size: 'Medium', note: '~day', price: '$400' },
    { size: 'Large', note: '', price: 'email' },
  ],
}

// ---------- Norwegian (bokmål) ----------------------------------------------
// Translated from the published English doc (rev 3). A doc published to cc-no
// replaces these section by section, as cc does for the English.

const builtInHeroNo: { lede: Text } = {
  lede: 'Jeg er en gråhåret fullstack-utvikler og gartner fra Canada, bosatt i Oslo. Med Gandalf-aktig visdom fra mange år med koding har jeg blitt som Gandalf den hvite: med AI som tryllestav koder jeg en million ganger raskere og står aldri fast. Ta kontakt hvis du trenger noen som kan stelle og dyrke kodehagen din.',
}

const builtInAboutNo: Text[] = [
  'Jeg er en kanadisk utvikler bosatt i Oslo. Etter en grad i informatikk fra Queen’s University jobbet jeg åtte år hos Evenica, en Microsoft-partner, med fullstack-utvikling for Store Fine Selskaper som Royal Canadian Mint. (#ERP #PIM #Dynamics365 #SQL #Angular #C, Git osv.)',
  'Så kom covid. Med Evenicas velsignelse startet jeg mitt eget firma for å hjelpe bønder med å selge lokalt. Det vokste til en fysisk butikk, og der fant jeg kjærligheten til å lage gelato. I de kalde, snørike vintrene underviste jeg i cybersikkerhet, IT og matematikk ved en lokal høyskole, og jeg tok frilansoppdrag. I mellomtiden fikk partneren min en akademisk stilling i Norge. (#Shopify #POS) Så vi flyttet til Oslo. For universitetet her designet og bygde jeg en forskningsdataplattform for BorealNet-prosjektet ved NMBU, med alt det nyeste. (#MinIO #dbt #PostgreSQL #Directus #Next.js #Claude, på engelsk og norsk)',
  'Nå ser jeg etter noe fast, så jeg også kan ta et tak ved årene her. RO!',
]

const builtInSkillsNo: { title: Text; body: Text }[] = [
  {
    title: 'Data engineering',
    body: 'Det betyr å hente inn data fra hvor som helst, kjøre dem gjennom pipelinen og få ut noe verdifullt og forutsigbart i andre enden.',
  },
  {
    title: 'PostgreSQL eller andre databaser',
    body: 'Skjemaer, migreringer, fulltekstsøk og PostGIS; dbt-modeller over rå og rensede lag; ren SQL som viser hvordan den kommer fram til svaret.',
  },
  {
    title: 'Fullstack TypeScript',
    body: 'Next.js- og React-apper over Postgres, fra skjemaet til skjermen. Før det: netthandel på Shopify og Dynamics 365.',
  },
  {
    title: 'IT',
    body: 'Linux, Git og de daglige verktøyene team er avhengige av. Tre år som lærer i grunnleggende cybersikkerhet.',
  },
]

const builtInProjectsNo: Project[] = [
  {
    slot: 'cc/project-starcade',
    name: 'STARCADE',
    line: 'En familiearkade: pikselspill jeg lager i Godot, fra en koselig gård i Norge til en bestemor på rømmen. Spilles i nettleseren med tastatur eller spillkontroll.',
    stack: 'Godot 4 · GDScript · WebAssembly',
    link: { href: '/starcade/', text: 'Spill' },
  },
  {
    slot: 'cc/project-janki',
    name: 'janki',
    line: 'Et personlig operativsystem: repetisjon med mellomrom (spaced repetition), en kunnskapsgraf, notater, oppgaver og små apper som kobles inn i ett felles skall.',
    stack: 'Next.js · TypeScript · PostgreSQL',
    link: { href: 'https://github.com/dunderjeep/janki', text: 'GitHub' },
  },
  {
    slot: 'cc/project-joblowski',
    name: 'Joblowski',
    line: 'Jobbsøk på tvers av flere kilder, med varsler, søknadsoversikt og CV-versjoner. Kjører inne i janki eller for seg selv.',
    stack: 'Next.js · PostgreSQL / PGlite',
  },
  {
    slot: 'cc/project-nutrilabel',
    name: 'NutriLabel',
    line: 'Næringsdeklarasjoner etter kanadiske (CFIA) og norske (EU) regler, rett fra oppskriftene. Motoren gir samme resultat som det opprinnelige regnearket for hvert eneste produkt.',
    stack: 'TypeScript · PostgreSQL / PGlite',
  },
  {
    slot: 'cc/project-specify',
    name: 'Specify-migreringsverktøy',
    line: 'Gjennomgår et ukjent uttrekk fra en museumssamling. Hvert funn får en vurdering (last inn, flagg, hold tilbake, spør) og SQL-en som gjenskaper det.',
    stack: 'Pythons standardbibliotek · SQL',
  },
]

const builtInPitchNo: Pitch = {
  headline: 'Clifford Coulter: hjelp med nett, data og IT for små team',
  offers: [
    { title: 'Nett', items: ['Personlige nettsider', 'Nettbutikk med Shopify og Stripe', 'Små skreddersydde apper'] },
    { title: 'Data', items: ['Databasemigrering og opprydding i PostgreSQL, eller i din database', 'Import', 'Rapporter'] },
    { title: 'IT', items: ['Datahjelp', 'Sikkerhetssjekk', 'Få verktøyene til å spille sammen'] },
  ],
  how: ['En kort samtale om hva du trenger', 'Fast pris, eller timepris for små jobber', 'Ukentlig oppfølging mens arbeidet pågår'],
  pricing: [
    { size: 'Liten', note: '~1 t', price: '$100' },
    { size: 'Middels', note: '~1 dag', price: '$400' },
    { size: 'Stor', note: '', price: 'e-post' },
  ],
}

// ---------- what the page shows: published copy over the defaults -----------

export interface PageCopy {
  hero: { lede: Text }
  about: Text[]
  skills: { title: Text; body: Text }[]
  projects: Project[]
  pitch: Pitch
}

export const builtIn: Record<Lang, PageCopy> = {
  en: { hero: builtInHero, about: builtInAbout, skills: builtInSkills, projects: builtInProjects, pitch: builtInPitch },
  no: { hero: builtInHeroNo, about: builtInAboutNo, skills: builtInSkillsNo, projects: builtInProjectsNo, pitch: builtInPitchNo },
}

/** The page's words: each section the doc has over the built-in one. */
export function pageCopy(lang: Lang, copy: SiteCopy): PageCopy {
  const b = builtIn[lang]
  return {
    hero: copy.hero ?? b.hero,
    about: copy.about ?? b.about,
    skills: copy.skills ?? b.skills,
    projects: copy.projects ?? b.projects,
    // Freelance falls back part by part: a doc that only rewrites the offers keeps the built-in pricing.
    pitch: { ...b.pitch, ...copy.pitch },
  }
}
