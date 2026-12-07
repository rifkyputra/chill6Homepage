import {
	createRootRouteWithContext,
	HeadContent,
	Outlet,
	useRouterState,
} from "@tanstack/react-router";
import Footer from "@/components/footer";
import Header from "@/components/header";
import "../index.css";

export type RouterAppContext = Record<string, never>;

export const Route = createRootRouteWithContext<RouterAppContext>()({
	component: RootComponent,
	head: () => ({
		meta: [
			{ title: "chill6 · top-up, cerita, games" },
			{
				name: "description",
				content:
					"Aplikasi premium dan top-up lewat WhatsApp, cerita interaktif, mini games, dan ulasan tempat tanpa nama.",
			},
		],
	}),
});

function RootComponent() {
	const journal = useRouterState({ select: state => state.location.pathname.replace(/\/$/, "") === "/jurnal" });
	if (journal) return <><HeadContent /><main><Outlet /></main></>;
	return (
		<>
			<HeadContent />
			<div className="flex min-h-svh flex-col pt-3">
				<Header />
				<main className="flex-1">
					<Outlet />
				</main>
				<Footer />
			</div>
		</>
	);
}
