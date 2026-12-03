/**
 * DunderJeep's pages, for a host to mount at its routes:
 *
 *   /studio                         Studio
 *   /leopardy                       Leopardy (quick play, with SAMPLE_BOARD)
 *   /leopardy/games                 LeopardyGames
 *   /leopardy/{host,play,view}/:id  LeopardyGame
 *   /babble, /babble/new, /babble/:id   BabbleLobby, BabbleNew, BabbleGame
 *   /food-pairing                   FoodPairing (signed in)
 *   /nanoking                       NaNo (signed in)
 *   /culture-club                   CultureClub
 *
 * Import 'dunderjeep/ui.css' once, in the host's layout for these pages.
 */
export { default as Leopardy } from './Leopardy'
export { LeopardyGames, LeopardyGame } from './LeopardyGames'
export { SAMPLE_BOARD } from './sampleBoard'
export { BabbleLobby, BabbleNew, BabbleGame } from './Babble'
export { default as FoodPairing } from './FoodPairing'
export { default as NaNo } from './NaNo'
export { default as CultureClub } from './CultureClub'
export { default as Studio, STUDIO_APPS, type StudioApp } from './Studio'
