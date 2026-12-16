import NodePageDisplay from "@/components/node"
import {notFound, permanentRedirect, redirect} from "next/navigation"
import {getAllNodes, getEntityFromPath, isExternalRedirect} from "@/lib/gql/gql-queries"
import {NodeUnion} from "@/lib/gql/__generated__/graphql"
import FlushCache from "@/components/patterns/elements/flush-cache"
import {getPathFromContext, PageProps, Slug} from "@/lib/drupal/utils"

// https://vercel.com/docs/functions/runtimes#max-duration
export const maxDuration = 60
// https://nextjs.org/docs/app/api-reference/file-conventions/route-segment-config/ensureStatic
export const ensureStatic = "navigation"

// Params are awaited outside of a Suspense boundary on purpose: paths not returned by
// generateStaticParams still render on their first request and are then cached (ISR), and
// redirects/404s keep their real status codes.
const NodePage = async (props: PageProps) => {
  const params = await props.params
  const path = getPathFromContext(params.slug)

  // Paths that start with /node/ should not be used.
  if (path.startsWith("/node/")) notFound()

  const {redirect: routeRedirect, entity} = await getEntityFromPath<NodeUnion>(path)

  if (routeRedirect?.permanent) permanentRedirect(routeRedirect.url)
  if (routeRedirect) redirect(routeRedirect.url)
  if (!entity) notFound()

  return (
    <main id="main-content" className="mb-50">
      {process.env.VERCEL_ENV !== "production" && <FlushCache currentPath={path} />}
      <NodePageDisplay node={entity} />
    </main>
  )
}

export const generateStaticParams = async (): Promise<Array<Slug>> => {
  // BUILD_PAGES is the number of pages to prerender: 0 (the default) for none, -1 for all, or the first N.
  const pagesToBuild = parseInt(process.env.BUILD_PAGES || "0") || 0

  // Cache Components requires at least one param to validate the route's static shell. `/home` is
  // the home page alias, which next.config.ts redirects to `/`, so it never serves stale content.
  if (pagesToBuild === 0) return [{slug: ["home"]}]

  // Only nodes that render a page: an external redirect would just prerender a redirect.
  const nodes = (await getAllNodes()).filter(
    node => !!node.path && node.path !== "/" && !node.path.startsWith("/node/") && !isExternalRedirect(node)
  )

  // Take the nodes of each content type in turn, so a partial build (and the HTML and accessibility checks in CI,
  // which cover the prerendered pages) includes every content type instead of only the first ones queried.
  const byType = Map.groupBy(nodes, node => node.__typename)
  const interleaved: NodeUnion[] = []
  for (let i = 0; interleaved.length < nodes.length; i++) {
    byType.forEach(typeNodes => typeNodes[i] && interleaved.push(typeNodes[i]))
  }

  const params = interleaved
    .slice(0, pagesToBuild < 0 ? undefined : pagesToBuild)
    .map(node => ({slug: (node.path as string).split("/").filter(part => !!part)}))

  // If Drupal couldn't be reached, build the placeholder and let every page render on its first request.
  return params.length ? params : [{slug: ["home"]}]
}

export default NodePage
