import { AVAILABILITY_LABEL, type Product } from "@/lib/catalog";
import { orderMessage, whatsappLink } from "@/lib/whatsapp-config";
import { RollText } from "./roll-text";

export function ProductCard({ product }: { product: Product }) {
	const available = product.availability === "available";
	return (
		<article className="flex flex-col justify-between gap-8 rounded-card bg-ink-800 p-4">
			<div className="flex items-start justify-between gap-3">
				<h3 className="font-semibold text-base tracking-[-0.02em]">
					{product.name}
				</h3>
				{!available && (
					<span className="shrink-0 rounded-full bg-ink-950 px-2 py-0.5 font-mono text-ink-500 text-xs">
						{AVAILABILITY_LABEL[product.availability]}
					</span>
				)}
			</div>
			<div className="flex flex-col gap-3">
				<div>
					<p className="font-mono text-sm">{product.price}</p>
					<p className="text-ink-500 text-sm">{product.note}</p>
				</div>
				{available ? (
					<a
						href={whatsappLink(orderMessage(product.name))}
						target="_blank"
						rel="noreferrer"
						className="inline-flex h-9 w-fit items-center rounded-control bg-paper px-3.5 font-semibold text-ink-950 text-sm"
					>
						<RollText>Pesan via WhatsApp</RollText>
					</a>
				) : (
					<span className="inline-flex h-9 items-center text-ink-500 text-sm">
						Belum bisa dipesan
					</span>
				)}
			</div>
		</article>
	);
}
