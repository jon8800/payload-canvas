import Link from 'next/link'

export function NotFoundMessage() {
  return (
    <section className="mx-auto flex min-h-[50vh] max-w-2xl flex-col items-center justify-center gap-6 px-6 py-24 text-center">
      <p className="text-sm font-medium tracking-wide text-muted-foreground uppercase">Error 404</p>
      <h1 className="text-4xl font-bold tracking-tight text-foreground md:text-5xl">This page does not exist</h1>
      <p className="text-lg text-muted-foreground">The link may be old, or the address may have a typo.</p>
      <Link
        href="/"
        className="inline-flex items-center rounded-md bg-primary px-5 py-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        Go to the home page
      </Link>
    </section>
  )
}
