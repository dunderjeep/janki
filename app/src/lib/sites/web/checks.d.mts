// Types for checks.mjs (see there).

export const SITE_KEY: RegExp
export const SLUG: RegExp
export function safeRel(p: unknown): p is string
export function httpUrl(u: unknown): u is string

export type GalleryKind = 'drawing' | 'photo' | 'video' | 'link'
export const GALLERY_KINDS: GalleryKind[]

interface PinBase {
  id: string
  rev: number
  publishedAt: string
  title: string
  caption: string
  alt: string
  width?: number
  height?: number
  files: { image: string | null }
}
export interface PhotoPin extends PinBase {
  kind: 'photo'
  width: number
  height: number
  animated: boolean
  files: { image: string }
}
export interface VideoPin extends PinBase {
  kind: 'video'
  youtubeId: string
  url: string
}
export interface LinkPin extends PinBase {
  kind: 'link'
  url: string
  host: string
}
export type Pin = PhotoPin | VideoPin | LinkPin

export function pinProblem(e: Record<string, unknown>): string | null
/** Drawings come back as they were (typed by the caller); pins are cleaned. */
export function cleanGallery(gallery: unknown, warn?: (msg: string) => void): (Pin | Record<string, unknown>)[]

export interface PostImage {
  n: number
  file: string
  width: number
  height: number
  alt: string
  caption: string
}
export interface Post {
  slug: string
  title: string
  summary: string
  rev: number
  firstPublishedAt: string
  publishedAt: string
  markdown: string
  words: number | null
  images: PostImage[]
}
export interface WritingFile {
  version: 1
  site: string
  generatedAt: string | null
  posts: Post[]
}

export const MAX_WRITING_BYTES: number
export const MAX_MARKDOWN: number
export function postProblem(p: unknown): string | null
export function cleanWriting(w: unknown, site: string, warn?: (msg: string) => void): WritingFile
export function writingFiles(w: WritingFile): string[]
export function writingDir(site: string): string
