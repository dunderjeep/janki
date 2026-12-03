'use client'
/** /studio: the DunderJeep launch pad, the front page for the games and toys. */
import Link from 'next/link'
import { Box, Button, Card, CardActions, CardContent, Chip, Container, Stack, Typography } from '@mui/material'

export type StudioApp = { title: string; href: string; blurb: string; tag: string; account?: boolean }

export const STUDIO_APPS: StudioApp[] = [
  { title: 'Leopardy', href: '/leopardy', blurb: 'A classroom quiz board. Quick play on one screen, or host a game that players join from their phones and buzz in.', tag: 'Games' },
  { title: 'Leopardy Games', href: '/leopardy/games', blurb: 'Make, host and manage saved Leopardy boards; join games you were sent.', tag: 'Games' },
  { title: 'Babble', href: '/babble', blurb: 'A two-player word game. Deal a board and send the link to a friend.', tag: 'Games' },
  { title: 'Food Pairing Lab', href: '/food-pairing', blurb: 'Log ingredient pairings, score their synergy and keep tasting notes.', tag: 'Kitchen', account: true },
  { title: 'Culture Club', href: '/culture-club', blurb: 'Ferments, starter swaps and culture lore.', tag: 'Kitchen' },
  { title: 'NaNoKingORamaThon', href: '/nanoking', blurb: 'Word-count goals for a book, a daily target, and a public leaderboard.', tag: 'Writing', account: true },
]

const linkComponent = Link as React.ElementType

export default function Studio({ signedIn, signInHref = '/login' }: { signedIn: boolean; signInHref?: string }) {
  return (
    <Box sx={{ minHeight: '100vh', background: 'radial-gradient(circle at 10% 20%, #e8ecff 0, #f7f7fb 30%, #fef6ef 75%)', pb: 8, color: '#111827' }}>
      <Container maxWidth="lg" sx={{ pt: { xs: 4, md: 8 }, pb: 4 }}>
        <Stack spacing={4}>
          <Stack spacing={2}>
            <Chip label="DunderJeep Studio" sx={{ alignSelf: 'flex-start', fontWeight: 700, letterSpacing: 0.5, background: '#111827', color: '#f8fafc' }} />
            <Typography variant="h3" fontWeight={800} lineHeight={1.1}>Games and kitchen toys</Typography>
            <Typography variant="body1" color="text.secondary" sx={{ maxWidth: 720 }}>
              Party games you can play with anyone who has the link, and a couple of notebooks for food and writing. Pick one to dive in.
            </Typography>
            <Stack direction="row" spacing={2} useFlexGap flexWrap="wrap">
              <Button component={linkComponent} href="/leopardy" variant="contained" size="large"
                sx={{ background: 'linear-gradient(120deg, #6366f1, #8b5cf6)', borderRadius: 2, fontWeight: 700, px: 3 }}>Launch Leopardy</Button>
              <Button component={linkComponent} href="/babble/new" variant="outlined" size="large" sx={{ borderRadius: 2, fontWeight: 700 }}>Deal a Babble game</Button>
            </Stack>
          </Stack>
          <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(3, 1fr)' } }}>
            {STUDIO_APPS.map((app) => (
              <Card key={app.title} elevation={4} sx={{ height: '100%', display: 'flex', flexDirection: 'column', borderRadius: 3, border: '1px solid rgba(0,0,0,0.06)', background: '#fff' }}>
                <CardContent sx={{ flexGrow: 1 }}>
                  <Stack direction="row" spacing={1} alignItems="center" mb={1}>
                    <Chip label={app.tag} size="small" sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }} />
                    {app.account && <Chip label="Account" size="small" color="primary" variant="outlined" />}
                  </Stack>
                  <Typography variant="h6" fontWeight={800} gutterBottom>{app.title}</Typography>
                  <Typography variant="body2" color="text.secondary">{app.blurb}</Typography>
                </CardContent>
                <CardActions sx={{ px: 2, pb: 2 }}>
                  <Button component={linkComponent} href={app.account && !signedIn ? `${signInHref}?callbackUrl=${encodeURIComponent(app.href)}` : app.href}
                    fullWidth variant="contained"
                    sx={{ borderRadius: 2, fontWeight: 700, textTransform: 'none', background: 'linear-gradient(135deg, #0ea5e9, #22c55e)' }}>
                    {app.account && !signedIn ? 'Sign in to open' : 'Open'}
                  </Button>
                </CardActions>
              </Card>
            ))}
          </Box>
        </Stack>
      </Container>
    </Box>
  )
}
