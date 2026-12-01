import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Container } from '@/components/layout/Container'
import { BrandMark } from '@/components/ui/BrandMark'
import { Surface } from '@/components/ui/Surface'
import { paths } from '@/routes/paths'

export function StarterPage({ notFound = false }: { notFound?: boolean }) {
  useEffect(() => {
    document.title = notFound
      ? 'Page not found | Zippy Admin & CRM'
      : 'Zippy Admin & CRM'
  }, [notFound])

  return (
    <Container className="grid min-h-svh place-items-center py-8 sm:py-12">
      <Surface className="w-full max-w-xl">
        <div className="flex items-center gap-3">
          <BrandMark />
          <p className="text-sm font-bold text-primary-dark">
            Zippy Admin &amp; CRM
          </p>
        </div>
        <span
          aria-hidden="true"
          className="mt-8 block h-1 w-12 rounded-full bg-accent"
        />
        <h1 className="mt-5 text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">
          {notFound
            ? 'This page isn’t here yet.'
            : 'A fresh start for your workspace.'}
        </h1>
        <p className="mt-3 text-base leading-relaxed text-muted">
          {notFound
            ? 'Return to the starter page to continue.'
            : 'Your Zippy admin and CRM foundation is ready. Preview the common sign-in experience.'}
        </p>
        {!notFound && (
          <Link
            to={paths.auth}
            className="mt-6 inline-flex min-h-11 items-center rounded-control bg-accent px-5 py-3 text-sm font-bold text-accent-ink transition-colors hover:bg-accent-dark hover:text-white"
          >
            Open sign in
          </Link>
        )}
        {notFound && (
          <Link
            to={paths.starter}
            className="mt-6 inline-flex min-h-11 items-center font-bold text-primary-dark underline underline-offset-4"
          >
            Back to starter
          </Link>
        )}
      </Surface>
    </Container>
  )
}
