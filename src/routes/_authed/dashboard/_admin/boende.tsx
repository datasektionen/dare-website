import { createFileRoute, redirect } from "@tanstack/react-router"
import { HousingBoard } from "@/components/housing/board"
import { boardQuery } from "@/lib/housing/queries"
import { featuresQuery } from "@/lib/settings/queries"

export const Route = createFileRoute("/_authed/dashboard/_admin/boende")({
  staticData: { title: "Boende", wide: true },
  head: () => ({ meta: [{ title: "Boende · Dashboard · dÅre 27" }] }),
  beforeLoad: async ({ context }) => {
    const features = await context.queryClient.ensureQueryData(featuresQuery)
    if (!features.housing) throw redirect({ to: "/dashboard/installningar" })
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(boardQuery),
  component: BoendePage,
})

function BoendePage() {
  const { user } = Route.useRouteContext()
  return <HousingBoard me={{ kthid: user.kthid, name: user.name }} />
}
